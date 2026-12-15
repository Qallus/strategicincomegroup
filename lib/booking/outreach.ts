// SERVER ONLY (service-role client).
// Booking outreach: planners pick the clients they need to meet and the app asks each one to
// book, follows up, and hands the client back to the planner after three tries.
//
//   Try 1  right away (or, for a later month, once that month opens on the booking page): email + text
//   Try 2  7 days later: email
//   Try 3  7 days after that: email + text
//   7 days after try 3 with no booking: back to the planner ("Needs you"), by email and dashboard alert.
//
// Texts and emails only go out 8am–8pm Arizona time, Monday to Friday. Email needs an address and
// email opt-in; a text needs a phone number and SMS opt-in (and no STOP). The moment the client books
// any appointment, outreach stops. Each message is logged in booking_outreach_messages.
// Run hourly by scripts/outreach-cron.mjs (POST /api/booking/outreach { action: "run" }).

import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { CONTACT } from "@/lib/public-site/site-data";
import {
  DEFAULT_TEMPLATES, OUTREACH_GAP_DAYS, OUTREACH_MAX_ATTEMPTS, fillTemplate, monthLabel,
  type OutreachClient, type OutreachMessage, type OutreachOverview, type OutreachPlanner, type OutreachRow,
  type OutreachTemplate, type OutreachTimeframe,
} from "./outreach-shared";

type Db = ReturnType<typeof createSupabaseAdminClient>;
type Json = Record<string, unknown>;
export type OutreachActor = { id: string; admin: boolean };

const db = () => createSupabaseAdminClient();
const MIGRATION = "202612150440_booking_outreach.sql";
const missingTable = (e: { code?: string; message?: string } | null) =>
  Boolean(e && (e.code === "42P01" || e.code === "PGRST205" || /booking_outreach/.test(e.message ?? "")));
const DAY = 86_400_000;
const AZ_OFFSET = 7 * 3_600_000; // Arizona is UTC-7 all year.

export class OutreachError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

function check<T>(r: { data: T; error: { code?: string; message?: string } | null }): T {
  if (r.error) {
    if (missingTable(r.error)) throw new OutreachError(`Booking outreach isn't set up yet. Run ${MIGRATION} in Supabase.`, 503);
    throw new OutreachError(r.error.message ?? "Database error.", 500);
  }
  return r.data;
}

// ── Time ─────────────────────────────────────────────────────────────────────

/** The first moment at or after `d` inside the send window (8:00–19:59 Arizona, Mon–Fri). */
export function inSendWindow(d: Date): Date {
  const az = new Date(d.getTime() - AZ_OFFSET);
  for (let i = 0; i < 8; i++) {
    const dow = az.getUTCDay();
    const hour = az.getUTCHours();
    if (dow !== 0 && dow !== 6 && hour >= 8 && hour < 20) return new Date(az.getTime() + AZ_OFFSET);
    if (dow !== 0 && dow !== 6 && hour < 8) {
      az.setUTCHours(8, 0, 0, 0);
      return new Date(az.getTime() + AZ_OFFSET);
    }
    az.setUTCDate(az.getUTCDate() + 1);
    az.setUTCHours(8, 0, 0, 0);
  }
  return d;
}

/** For a later month: the day that month opens on the booking page (its "book up to N days ahead"). */
function monthOpensAt(month: string, maxAdvanceDays: number) {
  const start = Date.parse(`${month.slice(0, 7)}-01T08:00:00-07:00`);
  return new Date(start - Math.max(1, maxAdvanceDays - 1) * DAY);
}

// ── Who's who ────────────────────────────────────────────────────────────────

type EmployeeRow = { id: string; profile_id: string | null; slug: string | null; full_name: string | null; email: string | null; account_email: string | null; phone: string | null };
type TypeRow = { id: string; name: string; slug: string; host_staff_id: string | null; host_slug: string | null; max_advance_days: number | null; is_active: boolean };

async function employees(): Promise<EmployeeRow[]> {
  return (check(await db().from("employee_profiles").select("id, profile_id, slug, full_name, email, account_email, phone")) ?? []) as EmployeeRow[];
}

async function activeTypes(): Promise<TypeRow[]> {
  return (check(await db().from("booking_types").select("id, name, slug, host_staff_id, host_slug, max_advance_days, is_active").eq("is_active", true).order("name")) ?? []) as TypeRow[];
}

function pagesFor(e: EmployeeRow, types: TypeRow[]) {
  return types
    .filter((t) => (e.profile_id && t.host_staff_id === e.profile_id) || (e.slug && t.host_slug === e.slug))
    .map((t) => ({ id: t.id, name: t.name, slug: t.slug, maxAdvanceDays: t.max_advance_days ?? 60 }));
}

async function myEmployeeId(actor: OutreachActor): Promise<string | null> {
  const r = await db().from("employee_profiles").select("id").eq("profile_id", actor.id).maybeSingle();
  return (r.data?.id as string | undefined) ?? null;
}

/** Planners who can send: anyone with an active booking page. Non-admins only themselves. */
async function plannerList(actor: OutreachActor) {
  const [emps, types, mine] = await Promise.all([employees(), activeTypes(), myEmployeeId(actor)]);
  const planners: OutreachPlanner[] = emps
    .map((e) => ({ id: e.id, name: e.full_name || "Team member", hasLogin: Boolean(e.profile_id), pages: pagesFor(e, types) }))
    .filter((p) => p.pages.length > 0 && (actor.admin || p.id === mine))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { planners, mine, emps, types };
}

// ── Clients ──────────────────────────────────────────────────────────────────

type ContactRow = {
  id: string; first_name: string | null; last_name: string | null; email: string | null; phone: string | null;
  email_opt_in: boolean | null; sms_opt_in: boolean | null; custom_fields: Json | null;
};
const CONTACT_COLS = "id, first_name, last_name, email, phone, email_opt_in, sms_opt_in, custom_fields";
const nameOf = (c: Pick<ContactRow, "first_name" | "last_name" | "email">) =>
  [c.first_name, c.last_name].filter(Boolean).join(" ").trim() || c.email || "Unnamed client";
const nameKey = (n: string) => n.trim().toLowerCase().replace(/\s+/g, " ");

async function loadClients(): Promise<ContactRow[]> {
  const out: ContactRow[] = [];
  for (let from = 0; ; from += 1000) {
    const rows = check(await db().from("contacts").select(CONTACT_COLS).eq("type", "contact").in("status", ["active", "converted"]).is("date_of_death", null).order("last_name").range(from, from + 999)) as ContactRow[] | null;
    out.push(...(rows ?? []));
    if (!rows || rows.length < 1000) break;
  }
  return out;
}

/** Planner and CSA per client: the staff choice (client_team), else the Redtail advisor name matched to a team member. */
async function teams(clients: ContactRow[]) {
  const [rows, aliases] = await Promise.all([
    db().from("client_team").select("contact_id, role, employee_profile_id"),
    db().from("advisor_aliases").select("name_key, employee_profile_id"),
  ]);
  const chosen = new Map<string, string>();
  for (const r of rows.data ?? []) chosen.set(`${r.contact_id}:${r.role}`, r.employee_profile_id as string);
  const alias = new Map((aliases.data ?? []).map((a) => [a.name_key as string, a.employee_profile_id as string]));
  const out = new Map<string, { planner: string | null; csa: string | null }>();
  for (const c of clients) {
    const rt = ((c.custom_fields ?? {}) as { redtail?: { writing_advisor?: string | null; servicing_advisor?: string | null } }).redtail ?? {};
    const pick = (role: "planner" | "csa", redtail?: string | null) =>
      chosen.get(`${c.id}:${role}`) ?? (redtail ? alias.get(nameKey(redtail)) ?? null : null);
    out.set(c.id, { planner: pick("planner", rt.writing_advisor), csa: pick("csa", rt.servicing_advisor) });
  }
  return out;
}

/** Last and next appointment per client, from bookings linked to the client or made with their email. */
async function meetings(clients: ContactRow[]) {
  const out = new Map<string, { last: string | null; next: string | null }>();
  if (!clients.length) return out;
  const byEmail = new Map<string, string[]>();
  for (const c of clients) if (c.email) byEmail.set(c.email.toLowerCase(), [...(byEmail.get(c.email.toLowerCase()) ?? []), c.id]);
  const rows: { contact_id: string | null; invitee_email: string | null; start_at: string }[] = [];
  const ids = clients.map((c) => c.id);
  const emails = [...byEmail.keys()];
  const cols = "contact_id, invitee_email, start_at";
  const live = ["confirmed", "completed", "pending"];
  for (let i = 0; i < ids.length; i += 150) {
    rows.push(...((check(await db().from("bookings").select(cols).in("status", live).in("contact_id", ids.slice(i, i + 150))) ?? []) as typeof rows));
  }
  for (let i = 0; i < emails.length; i += 100) {
    rows.push(...((check(await db().from("bookings").select(cols).in("status", live).in("invitee_email", emails.slice(i, i + 100))) ?? []) as typeof rows));
  }
  const now = new Date().toISOString();
  for (const r of rows) {
    const owners = new Set<string>([...(r.contact_id ? [r.contact_id] : []), ...(byEmail.get((r.invitee_email ?? "").toLowerCase()) ?? [])]);
    for (const id of owners) {
      const m = out.get(id) ?? { last: null, next: null };
      if (r.start_at < now) { if (!m.last || r.start_at > m.last) m.last = r.start_at; }
      else if (!m.next || r.start_at < m.next) m.next = r.start_at;
      out.set(id, m);
    }
  }
  return out;
}

const OUTREACH_COLS =
  "id, contact_id, status, timeframe, target_month, attempts, next_attempt_at, last_attempt_at, booked_at, handed_back_at, outcome_note, created_at, booking_type_id, planner_employee_id";

/** The open outreach per client, or else the latest one. */
async function latestOutreach(): Promise<Map<string, OutreachRow & { contact_id: string }>> {
  const rows = (check(await db().from("booking_outreach").select(OUTREACH_COLS).gte("created_at", new Date(Date.now() - 400 * DAY).toISOString()).order("created_at", { ascending: true }).limit(5000)) ?? []) as (OutreachRow & { contact_id: string })[];
  const out = new Map<string, OutreachRow & { contact_id: string }>();
  for (const r of rows) {
    const prev = out.get(r.contact_id);
    const open = (s: string) => s === "active" || s === "needs_planner";
    if (!prev || !open(prev.status) || open(r.status)) out.set(r.contact_id, r);
  }
  return out;
}

/** Stop outreach for clients who have booked since it started. Returns how many were marked booked. */
async function markBooked(rows: { id: string; contact_id: string; created_at: string }[]): Promise<number> {
  if (!rows.length) return 0;
  const contacts = (check(await db().from("contacts").select("id, email").in("id", [...new Set(rows.map((r) => r.contact_id))])) ?? []) as { id: string; email: string | null }[];
  const emailOf = new Map(contacts.map((c) => [c.id, c.email?.toLowerCase() ?? null]));
  let marked = 0;
  for (const r of rows) {
    const email = emailOf.get(r.contact_id);
    const since = () => db().from("bookings").select("id, created_at").in("status", ["confirmed", "pending", "completed"]).gte("created_at", r.created_at).order("created_at").limit(1);
    const [byId, byEmail] = await Promise.all([
      since().eq("contact_id", r.contact_id),
      email ? since().ilike("invitee_email", email.replace(/[%\\]/g, "")) : Promise.resolve({ data: [] as { id: string; created_at: string }[] }),
    ]);
    const b = [...(byId.data ?? []), ...(byEmail.data ?? [])].sort((x, y) => x.created_at.localeCompare(y.created_at))[0];
    if (!b) continue;
    const { data: upd } = await db().from("booking_outreach")
      .update({ status: "booked", booked_booking_id: b.id, booked_at: b.created_at, next_attempt_at: null, updated_at: new Date().toISOString() })
      .eq("id", r.id).in("status", ["active", "needs_planner"]).select("id");
    if (upd?.length) marked++;
  }
  return marked;
}

// ── Templates & links ────────────────────────────────────────────────────────

export async function loadTemplates(): Promise<OutreachTemplate[]> {
  const { data, error } = await db().from("booking_outreach_templates").select("timeframe, attempt, subject, email_body, sms_body");
  if (error && !missingTable(error)) throw new OutreachError(error.message, 500);
  return DEFAULT_TEMPLATES.map((d) => {
    const saved = (data ?? []).find((r) => r.timeframe === d.timeframe && r.attempt === d.attempt);
    return saved ? { ...d, subject: saved.subject, email_body: saved.email_body, sms_body: saved.sms_body ?? "", saved: true } : { ...d, saved: false };
  });
}

export async function saveTemplate(actor: OutreachActor, input: Json) {
  if (!actor.admin) throw new OutreachError("Only an Admin can change the outreach wording.", 403);
  const timeframe = input.timeframe === "month" ? "month" : input.timeframe === "soon" ? "soon" : null;
  const attempt = Number(input.attempt);
  if (!timeframe || ![1, 2, 3].includes(attempt)) throw new OutreachError("Unknown template.");
  if (input.reset === true) {
    check(await db().from("booking_outreach_templates").delete().eq("timeframe", timeframe).eq("attempt", attempt));
    return loadTemplates();
  }
  const subject = String(input.subject ?? "").trim();
  const email_body = String(input.email_body ?? "").trim();
  const sms_body = String(input.sms_body ?? "").trim();
  if (!subject || subject.length > 200) throw new OutreachError("Add a subject (up to 200 characters).");
  if (!email_body || email_body.length > 5000) throw new OutreachError("Add the email text (up to 5,000 characters).");
  if (sms_body.length > 480) throw new OutreachError("Keep the text message under 480 characters.");
  check(await db().from("booking_outreach_templates").upsert({ timeframe, attempt, subject, email_body, sms_body, updated_by: actor.id, updated_at: new Date().toISOString() }));
  return loadTemplates();
}

const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_SITE_URL || "https://app.strategicincomegroup.com").replace(/\/$/, "");

/** The short "how to book" video from Media Studio (falls back to the app tour). */
export async function howToVideoUrl(): Promise<string | null> {
  const { data } = await db().from("media_assets").select("title, file_url").eq("asset_type", "video").in("title", ["SIG Booking (widescreen)", "SIG App Tour"]);
  const pick = (t: string) => (data ?? []).find((r) => r.title === t)?.file_url as string | undefined;
  return pick("SIG Booking (widescreen)") ?? pick("SIG App Tour") ?? null;
}

// ── Overview ─────────────────────────────────────────────────────────────────

export async function outreachOverview(actor: OutreachActor, plannerParam?: string | null): Promise<OutreachOverview> {
  const { planners, mine, emps } = await plannerList(actor);
  const plannerId = planners.find((p) => p.id === plannerParam)?.id ?? planners.find((p) => p.id === mine)?.id ?? planners[0]?.id ?? null;
  const base = { planners, plannerId, canChoosePlanner: actor.admin, canEditTemplates: actor.admin, templates: await loadTemplates(), videoUrl: await howToVideoUrl() };

  let latest: Awaited<ReturnType<typeof latestOutreach>>;
  try {
    latest = await latestOutreach();
  } catch (e) {
    if (e instanceof OutreachError && e.status === 503) return { ...base, clients: [], setupNeeded: e.message };
    throw e;
  }
  // Catch up on anyone who booked since the last hourly run.
  const open = [...latest.values()].filter((r) => r.status === "active" || r.status === "needs_planner");
  if (await markBooked(open)) latest = await latestOutreach();

  if (!plannerId) return { ...base, clients: [] };
  const all = await loadClients();
  const team = await teams(all);
  const empName = new Map(emps.map((e) => [e.id, e.full_name || "Team member"]));
  // A planner sees their own clients; an Admin also sees clients with no planner yet.
  const mineOnly = all.filter((c) => {
    const p = team.get(c.id)?.planner ?? null;
    return p === plannerId || (actor.admin && !p);
  });
  const met = await meetings(mineOnly);
  const clients: OutreachClient[] = mineOnly.map((c) => {
    const t = team.get(c.id);
    const o = latest.get(c.id) ?? null;
    return {
      id: c.id,
      name: nameOf(c),
      email: c.email,
      phone: c.phone,
      canEmail: Boolean(c.email && c.email_opt_in !== false),
      canText: Boolean(c.phone && c.sms_opt_in),
      plannerId: t?.planner ?? null,
      plannerName: t?.planner ? empName.get(t.planner) ?? null : null,
      csaName: t?.csa ? empName.get(t.csa) ?? null : null,
      lastMeeting: met.get(c.id)?.last ?? null,
      nextMeeting: met.get(c.id)?.next ?? null,
      outreach: o ? (({ contact_id: _c, ...rest }) => rest)(o) : null,
    };
  });
  return { ...base, clients };
}

// ── Start / decide ───────────────────────────────────────────────────────────

export type StartInput = { plannerId: string; bookingTypeId: string; contactIds: string[]; timeframe: OutreachTimeframe; month?: string | null };

export async function startOutreach(actor: OutreachActor, input: StartInput) {
  const { planners } = await plannerList(actor);
  const planner = planners.find((p) => p.id === input.plannerId);
  if (!planner) throw new OutreachError(actor.admin ? "Choose a planner with a booking page." : "You can only send from your own booking page.", 403);
  const page = planner.pages.find((p) => p.id === input.bookingTypeId);
  if (!page) throw new OutreachError("Choose one of the planner's booking pages.");
  const timeframe: OutreachTimeframe = input.timeframe === "month" ? "month" : "soon";
  let month: string | null = null;
  if (timeframe === "month") {
    const m = /^(\d{4})-(\d{2})/.exec(String(input.month ?? ""));
    if (!m) throw new OutreachError("Choose a month.");
    month = `${m[1]}-${m[2]}-01`;
    const thisMonth = new Date(Date.now() - AZ_OFFSET).toISOString().slice(0, 7);
    if (month.slice(0, 7) < thisMonth) throw new OutreachError("That month has passed.");
    if (Date.parse(month) > Date.now() + 366 * DAY) throw new OutreachError("Choose a month within the next year.");
  }
  const ids = [...new Set(input.contactIds.filter((id) => /^[0-9a-f-]{36}$/i.test(id)))].slice(0, 300);
  if (!ids.length) throw new OutreachError("Tick at least one client.");

  // Only clients this planner may reach (theirs, or unassigned for an Admin), not already in outreach.
  const overview = await outreachOverview(actor, planner.id);
  const allowed = new Map(overview.clients.map((c) => [c.id, c]));
  const skipped: { id: string; name: string; reason: string }[] = [];
  const rows: Json[] = [];
  const now = new Date();
  const first = timeframe === "month" ? new Date(Math.max(now.getTime(), monthOpensAt(month!, page.maxAdvanceDays).getTime())) : now;
  for (const id of ids) {
    const c = allowed.get(id);
    if (!c) { skipped.push({ id, name: "Client", reason: "Not one of this planner's clients." }); continue; }
    if (c.outreach && (c.outreach.status === "active" || c.outreach.status === "needs_planner")) { skipped.push({ id, name: c.name, reason: "Already in outreach." }); continue; }
    if (!c.canEmail && !c.canText) { skipped.push({ id, name: c.name, reason: "No email or textable phone on file." }); continue; }
    rows.push({
      contact_id: id, planner_employee_id: planner.id, booking_type_id: page.id, timeframe, target_month: month,
      status: "active", attempts: 0, next_attempt_at: inSendWindow(first).toISOString(), created_by: actor.id,
    });
  }
  let created: string[] = [];
  if (rows.length) {
    const inserted = check(await db().from("booking_outreach").insert(rows).select("id")) as { id: string }[] | null;
    created = (inserted ?? []).map((r) => r.id);
  }
  // Send the first try now when it's due and inside the send window.
  const run = created.length ? await runOutreach({ ids: created }) : null;
  return { created: created.length, skipped, run };
}

export async function decideOutreach(actor: OutreachActor, id: string, action: string, note?: string | null) {
  const row = check(await db().from("booking_outreach").select(OUTREACH_COLS).eq("id", id).maybeSingle()) as (OutreachRow & { contact_id: string }) | null;
  if (!row) throw new OutreachError("Not found.", 404);
  if (!actor.admin && row.planner_employee_id !== (await myEmployeeId(actor))) throw new OutreachError("Not found.", 404);
  const at = new Date().toISOString();
  const clean = note ? String(note).trim().slice(0, 500) || null : null;
  let patch: Json;
  switch (action) {
    case "restart": // Three more tries, starting now.
      patch = { status: "active", attempts: 0, next_attempt_at: inSendWindow(new Date()).toISOString(), handed_back_at: null, outcome_note: clean };
      break;
    case "stop":
      patch = { status: "stopped", next_attempt_at: null, outcome_note: clean ?? "Stopped by the planner." };
      break;
    case "booked":
      patch = { status: "booked", booked_at: at, next_attempt_at: null, outcome_note: clean ?? "Booked by the planner." };
      break;
    default:
      throw new OutreachError("Unknown action.");
  }
  check(await db().from("booking_outreach").update({ ...patch, updated_at: at }).eq("id", id));
  if (action === "restart") await runOutreach({ ids: [id] });
  return { ok: true };
}

export async function outreachHistory(actor: OutreachActor, id: string): Promise<OutreachMessage[]> {
  const row = check(await db().from("booking_outreach").select("planner_employee_id").eq("id", id).maybeSingle()) as { planner_employee_id: string } | null;
  if (!row) throw new OutreachError("Not found.", 404);
  if (!actor.admin && row.planner_employee_id !== (await myEmployeeId(actor))) throw new OutreachError("Not found.", 404);
  return (check(await db().from("booking_outreach_messages").select("id, attempt, channel, status, to_address, subject, body, error, redtail_logged_at, created_at").eq("outreach_id", id).order("created_at")) ?? []) as OutreachMessage[];
}

// ── Sending ──────────────────────────────────────────────────────────────────

export type OutreachRunResult = { ok: boolean; sent: { email: number; sms: number }; skipped: number; failed: number; booked: number; handedBack: number; errors: string[] };

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const firstWord = (n: string) => n.trim().split(/\s+/)[0] || n;

export function renderOutreachEmail(t: OutreachTemplate, data: Record<string, string>, plannerName: string, when: string) {
  const subject = fillTemplate(t.subject, data).replace(/\s+/g, " ").trim();
  const paras = fillTemplate(t.email_body, data).split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const html = (p: string) => `<p style="margin:0 0 14px;color:#1f2937;font-size:15px;line-height:1.6">${esc(p).replace(/\n/g, "<br/>")}</p>`;
  return { subject, paras, htmlBody: paras.map(html).join(""), plannerName, when };
}

async function sendOne(sb: Db, o: OutreachRow & { contact_id: string }, attempt: number, ctx: SendContext, result: OutreachRunResult) {
  const c = ctx.contacts.get(o.contact_id);
  const e = ctx.employees.get(o.planner_employee_id);
  const page = o.booking_type_id ? ctx.types.get(o.booking_type_id) : null;
  const log = (row: Json) => sb.from("booking_outreach_messages").insert({ outreach_id: o.id, contact_id: o.contact_id, attempt, ...row });
  const template = ctx.templates.find((t) => t.timeframe === o.timeframe && t.attempt === attempt)!;
  if (!c || !e || !page) {
    await log({ channel: "email", status: "skipped", error: !c ? "Client no longer exists." : !e ? "Planner no longer exists." : "The booking page was removed or turned off." });
    result.skipped++;
    return;
  }
  const plannerName = e.full_name || "your planner";
  const month = monthLabel(o.target_month);
  const data: Record<string, string> = {
    first_name: c.first_name?.trim() || "there",
    planner_name: plannerName,
    planner_first_name: firstWord(plannerName),
    month,
    timeframe: o.timeframe === "month" ? `in ${month}` : "in the next few weeks",
    booking_link: `${appUrl()}/book/${encodeURIComponent(page.slug)}`,
    video_link: ctx.videoUrl ?? "",
    office_phone: CONTACT.phone,
  };

  // Email
  const replyTo = e.email || e.account_email || undefined;
  if (!c.email || c.email_opt_in === false) {
    await log({ channel: "email", status: "skipped", to_address: c.email, error: c.email ? "Email opt-in is off." : "No email address." });
    result.skipped++;
  } else if (!ctx.smtp) {
    await log({ channel: "email", status: "skipped", to_address: c.email, error: "Email isn't configured." });
    result.skipped++;
  } else {
    const r = renderOutreachEmail(template, data, plannerName, o.timeframe === "month" ? `Any time in ${month}` : "In the next few weeks");
    const { emailShell } = await import("./notify");
    const video = ctx.videoUrl
      ? `<p style="margin:0 0 8px;font-size:14px"><a href="${esc(ctx.videoUrl)}" style="color:#1b2f6e">Watch a short video on how to book</a></p>`
      : "";
    const html = emailShell({
      preheader: r.paras[1]?.slice(0, 120) ?? r.subject,
      heading: o.timeframe === "month" ? `Let's plan for ${month}` : "Let's find a time to meet",
      intro: r.paras[0] ?? "",
      rows: [["With", plannerName], ["When", r.when]],
      body: r.paras.slice(1).map((p) => `<p style="margin:0 0 14px;color:#1f2937;font-size:15px;line-height:1.6">${esc(p).replace(/\n/g, "<br/>")}</p>`).join("") + video,
      cta: { label: "Pick a time", href: data.booking_link },
      footer: `Questions? Reply to this email or call <a href="${CONTACT.phoneHref}" style="color:#1b2f6e">${CONTACT.phone}</a>.<br/>Strategic Income Group · <a href="${appUrl()}" style="color:#1b2f6e">${appUrl().replace(/^https?:\/\//, "")}</a>`,
    });
    const text = [...r.paras, "", `Pick a time: ${data.booking_link}`, ...(ctx.videoUrl ? [`How to book (video): ${ctx.videoUrl}`] : []), `Questions? Call ${CONTACT.phone}.`].join("\n\n");
    try {
      const { sendSmtpEmail } = await import("@/lib/email/smtp");
      const sent = await sendSmtpEmail({ to: c.email, subject: r.subject, html, text, replyTo });
      if (sent.ok) { await log({ channel: "email", status: "sent", to_address: c.email, subject: r.subject, body: text }); result.sent.email++; }
      else { await log({ channel: "email", status: "failed", to_address: c.email, subject: r.subject, error: (sent as { reason?: string }).reason ?? "Not sent." }); result.failed++; }
    } catch (err) {
      await log({ channel: "email", status: "failed", to_address: c.email, subject: r.subject, error: (err instanceof Error ? err.message : "Send failed.").slice(0, 500) });
      result.failed++;
    }
  }

  // Text (only on tries whose wording has one)
  if (!template.sms_body.trim()) return;
  if (!c.phone || !c.sms_opt_in) {
    await log({ channel: "sms", status: "skipped", to_address: c.phone, error: c.phone ? "SMS opt-in is off." : "No phone number." });
    result.skipped++;
    return;
  }
  if (!ctx.twilio) {
    await log({ channel: "sms", status: "skipped", to_address: c.phone, error: "Texting isn't configured." });
    result.skipped++;
    return;
  }
  const { toE164 } = await import("@/lib/sms/contacts");
  const to = toE164(c.phone.replace(/\s*x\d+$/i, "")) || c.phone;
  let body = fillTemplate(template.sms_body, data).replace(/[ \t]+/g, " ").trim();
  if (!/\bSTOP\b/.test(body)) body += " Reply STOP to opt out.";
  try {
    const { getOrCreateConversation, sendSms } = await import("@/lib/twilio/sms");
    let conversationId: string | undefined;
    try { conversationId = await getOrCreateConversation(to, nameOf(c)); } catch { conversationId = undefined; }
    await sendSms({ to, body, conversationId });
    await log({ channel: "sms", status: "sent", to_address: to, body });
    result.sent.sms++;
  } catch (err) {
    await log({ channel: "sms", status: "failed", to_address: to, body, error: (err instanceof Error ? err.message : "Send failed.").slice(0, 500) });
    result.failed++;
  }
}

type SendContext = {
  contacts: Map<string, ContactRow>;
  employees: Map<string, EmployeeRow>;
  types: Map<string, TypeRow>;
  templates: OutreachTemplate[];
  videoUrl: string | null;
  smtp: boolean;
  twilio: boolean;
};

/** Tell each planner which clients came back to them. One email and one dashboard alert per planner. */
async function handBack(rows: (OutreachRow & { contact_id: string })[], ctx: SendContext) {
  const byPlanner = new Map<string, (OutreachRow & { contact_id: string })[]>();
  for (const r of rows) byPlanner.set(r.planner_employee_id, [...(byPlanner.get(r.planner_employee_id) ?? []), r]);
  for (const [plannerId, list] of byPlanner) {
    const e = ctx.employees.get(plannerId);
    if (!e) continue;
    const names = list.map((r) => { const c = ctx.contacts.get(r.contact_id); return c ? nameOf(c) : "A client"; });
    const title = names.length === 1 ? `${names[0]} hasn't booked after 3 tries` : `${names.length} clients haven't booked after 3 tries`;
    const message = `We've reached out ${OUTREACH_MAX_ATTEMPTS} times. How would you like to proceed? Bookings → Outreach.`;
    if (e.profile_id) {
      try {
        const { createDashboardNotification } = await import("@/lib/notifications/notify");
        await createDashboardNotification({ type: "follow_up_requested", title, message, userId: e.profile_id, category: "bookings", severity: "info", metadata: { href: "/dashboard/bookings?tab=outreach", outreach_ids: list.map((r) => r.id) } });
      } catch (err) { console.error("[outreach] dashboard alert failed", err instanceof Error ? err.message : err); }
    }
    const to = e.email || e.account_email;
    if (to && ctx.smtp) {
      try {
        const { emailShell } = await import("./notify");
        const { sendSmtpEmail } = await import("@/lib/email/smtp");
        const href = `${appUrl()}/dashboard/bookings?tab=outreach`;
        await sendSmtpEmail({
          to,
          subject: title,
          html: emailShell({
            preheader: message, heading: "Clients who haven't booked",
            intro: `Hi ${firstWord(e.full_name || "there")}, we've reached out to ${names.length === 1 ? "this client" : "these clients"} ${OUTREACH_MAX_ATTEMPTS} times by email and text without a booking. How would you like to proceed?`,
            rows: names.map((n) => ["Client", n] as [string, string]),
            body: `<p style="margin:0 0 14px;color:#1f2937;font-size:14px;line-height:1.6">In Outreach you can try three more times, mark them booked if you set it up another way, or stop.</p>`,
            cta: { label: "Open Outreach", href },
            footer: "Strategic Income Group · booking outreach",
          }),
          text: `${title}\n\n${names.join("\n")}\n\n${message}\n${href}`,
        });
      } catch (err) { console.error("[outreach] planner email failed", err instanceof Error ? err.message : err); }
    }
  }
}

/** Send every try that's due (or just `ids`), stop for anyone who booked, and hand back after the last try. */
export async function runOutreach(opts: { ids?: string[]; now?: Date } = {}): Promise<OutreachRunResult> {
  const sb = db();
  const now = opts.now ?? new Date();
  const result: OutreachRunResult = { ok: true, sent: { email: 0, sms: 0 }, skipped: 0, failed: 0, booked: 0, handedBack: 0, errors: [] };
  try {
    let q = sb.from("booking_outreach").select(OUTREACH_COLS).eq("status", "active").lte("next_attempt_at", now.toISOString()).order("next_attempt_at").limit(300);
    if (opts.ids?.length) q = q.in("id", opts.ids);
    let due = (check(await q) ?? []) as (OutreachRow & { contact_id: string })[];
    if (!due.length) return result;

    result.booked = await markBooked(due);
    if (result.booked) {
      const stillOpen = new Set(((check(await sb.from("booking_outreach").select("id").in("id", due.map((d) => d.id)).eq("status", "active")) ?? []) as { id: string }[]).map((r) => r.id));
      due = due.filter((d) => stillOpen.has(d.id));
    }

    const [{ hasSmtpConfig }, { hasTwilioConfig }] = await Promise.all([import("@/lib/email/smtp"), import("@/lib/twilio/client")]);
    const [contacts, emps, types, templates, videoUrl, smtp, twilio] = await Promise.all([
      due.length ? sb.from("contacts").select(`${CONTACT_COLS}, status, date_of_death`).in("id", [...new Set(due.map((d) => d.contact_id))]).then((r) => (r.data ?? []) as (ContactRow & { status: string; date_of_death: string | null })[]) : [],
      employees(),
      sb.from("booking_types").select("id, name, slug, host_staff_id, host_slug, max_advance_days, is_active").then((r) => (r.data ?? []) as TypeRow[]),
      loadTemplates(),
      howToVideoUrl(),
      hasSmtpConfig(),
      hasTwilioConfig(),
    ]);
    const ctx: SendContext = {
      // Clients who are no longer active, or have passed away, get nothing more.
      contacts: new Map(contacts.filter((c) => ["active", "converted"].includes(c.status) && !c.date_of_death).map((c) => [c.id, c])),
      employees: new Map(emps.map((e) => [e.id, e])),
      types: new Map(types.filter((t) => t.is_active).map((t) => [t.id, t])),
      templates, videoUrl, smtp, twilio,
    };

    const handBacks: (OutreachRow & { contact_id: string })[] = [];
    const windowOpen = inSendWindow(now).getTime() <= now.getTime();
    for (const o of due) {
      if (o.attempts >= OUTREACH_MAX_ATTEMPTS) {
        const { data } = await sb.from("booking_outreach")
          .update({ status: "needs_planner", handed_back_at: now.toISOString(), next_attempt_at: null, updated_at: now.toISOString() })
          .eq("id", o.id).eq("status", "active").eq("attempts", o.attempts).select("id");
        if (data?.length) { handBacks.push(o); result.handedBack++; }
        continue;
      }
      if (!windowOpen) {
        await sb.from("booking_outreach").update({ next_attempt_at: inSendWindow(now).toISOString(), updated_at: now.toISOString() }).eq("id", o.id).eq("status", "active").eq("attempts", o.attempts);
        continue;
      }
      const attempt = o.attempts + 1;
      const next = attempt >= OUTREACH_MAX_ATTEMPTS
        ? new Date(now.getTime() + OUTREACH_GAP_DAYS * DAY) // hand back a week after the last try
        : inSendWindow(new Date(now.getTime() + OUTREACH_GAP_DAYS * DAY));
      // Claim this try so a second run can't send it twice.
      const { data: claimed } = await sb.from("booking_outreach")
        .update({ attempts: attempt, last_attempt_at: now.toISOString(), next_attempt_at: next.toISOString(), updated_at: now.toISOString() })
        .eq("id", o.id).eq("status", "active").eq("attempts", o.attempts).select("id");
      if (!claimed?.length) continue;
      try {
        await sendOne(sb, o, attempt, ctx, result);
      } catch (err) {
        result.errors.push(`${o.id}: ${err instanceof Error ? err.message : "failed"}`);
      }
    }
    if (handBacks.length) await handBack(handBacks, ctx);
  } catch (err) {
    result.ok = false;
    result.errors.push(err instanceof Error ? err.message : "Outreach run failed.");
  }
  return result;
}
