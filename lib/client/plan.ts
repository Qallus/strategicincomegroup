import "server-only";
import { PHASES, SOLUTIONS } from "@/lib/public-site/site-data";
import { logClientEvent, type ClientIdentity } from "./access";
import { db, loadAccount, needVisible, ok, type Actor } from "./admin";
import { familyOf, notReady } from "./documents";
import { ownPhoto } from "./photos";
import { ClientApiError } from "./guard";
import { clientMeetings } from "./meetings";
import { cleanChanges, CHANGE_FIELDS } from "./profile-fields";
import type { ChangeRequest, ClientPlan, ClientProfile, PlanPage, ReviewCard, StaffPlan } from "./types";

// "My Plan" (set by staff) and the client's own details, which they can ask SIG to change.
// Redtail is the master record, so a client never edits their details directly.

const UUID = /^[0-9a-f-]{36}$/i;
const EMPTY: ClientPlan = { phase: null, nextReview: null, services: [] };

async function planOf(contactId: string): Promise<ClientPlan> {
  const p = ok(await db().from("client_plan").select("phase,next_review_on,services").eq("contact_id", contactId).maybeSingle());
  return p ? { phase: p.phase, nextReview: p.next_review_on, services: (p.services as string[]).filter((h) => SOLUTIONS.some((s) => s.href === h)) } : EMPTY;
}
type Row = { id: string; changes: Record<string, string>; note: string; status: ChangeRequest["status"]; reply: string; created_at: string; decided_at: string | null };
async function requestsOf(contactId: string, limit = 20): Promise<ChangeRequest[]> {
  const rows = ok(await db().from("client_change_requests").select("id,changes,note,status,reply,created_at,decided_at").eq("contact_id", contactId).order("created_at", { ascending: false }).limit(limit)) ?? [];
  return (rows as unknown as Row[]).map((r) => ({ id: r.id, changes: cleanChanges(r.changes), note: r.note, status: r.status, reply: r.reply, at: r.created_at, decidedAt: r.decided_at }));
}
async function details(contactId: string) {
  const c = ok(await db().from("contacts").select(`first_name,last_name,redtail_id,${CHANGE_FIELDS.map((f) => f.key).join(",")}`).eq("id", contactId).single()) as unknown as Record<string, string | number | null>;
  return {
    name: [c.first_name, c.last_name].filter(Boolean).join(" "),
    inRedtail: c.redtail_id !== null,
    values: Object.fromEntries(CHANGE_FIELDS.map((f) => [f.key, String(c[f.key] ?? "")])),
  };
}
async function soon<T>(run: () => Promise<T>): Promise<T | null> {
  try {
    return await run();
  } catch (e) {
    if (notReady(e)) return null;
    throw e;
  }
}

// ── Client ───────────────────────────────────────────────────────────────────
export const clientPlanPage = (contactId: string): Promise<PlanPage | null> => soon(async () => {
  const [plan, meetings] = await Promise.all([planOf(contactId), clientMeetings(contactId)]);
  return {
    ...plan, phaseInfo: plan.phase ? PHASES[plan.phase - 1] ?? null : null,
    past: meetings.filter((m) => !m.upcoming && m.status !== "canceled" && m.status !== "no_show").slice(0, 10).map((m) => ({ id: m.id, name: m.name, host: m.host, start: m.start, timezone: m.timezone })),
  };
});
export const reviewCard = (contactId: string): Promise<ReviewCard> => soon(async () => ({ next: (await planOf(contactId)).nextReview })).then((r) => r ?? { next: null });

export async function clientProfile(contactId: string): Promise<ClientProfile> {
  const [d, family, requests, photo] = await Promise.all([details(contactId), familyOf(contactId), soon(() => requestsOf(contactId, 5)), ownPhoto(contactId)]);
  return { name: d.name, values: d.values, family: family.map((f) => f.name), requests, photo };
}

export async function askChange(me: ClientIdentity, raw: unknown, note: string, ip: string | null) {
  const d = await details(me.contactId);
  const changes = Object.fromEntries(Object.entries(cleanChanges(raw)).filter(([k, v]) => v !== d.values[k]));
  const text = note.replace(/\u0000/g, "").trim().slice(0, 1000);
  if (!Object.keys(changes).length && !text) throw new ClientApiError("Please change something first.", 400);
  if (changes.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(changes.email)) throw new ClientApiError("Please check the email address.", 400);
  if (changes.phone && changes.phone.replace(/\D/g, "").length < 10) throw new ClientApiError("Please check the phone number.", 400);
  const { count, error: e } = await db().from("client_change_requests").select("id", { count: "exact", head: true }).eq("contact_id", me.contactId).gte("created_at", new Date(Date.now() - 86_400_000).toISOString());
  if (e) throw e;
  if ((count ?? 0) >= 5) throw new ClientApiError("That's a lot of requests for one day. Please call us.", 429);
  const { error } = await db().from("client_change_requests").insert({ contact_id: me.contactId, changes, note: text });
  if (error?.code === "23505") throw new ClientApiError("You already have a request waiting.", 409);
  if (error) throw error;
  await logClientEvent({ contactId: me.contactId, actorId: me.profileId, actorType: "client", action: "change_requested", details: { fields: Object.keys(changes) }, ip });
}

export async function cancelChange(me: ClientIdentity, id: string, ip: string | null) {
  const r = UUID.test(id) ? ok(await db().from("client_change_requests").update({ status: "canceled", decided_at: new Date().toISOString() }).eq("id", id).eq("contact_id", me.contactId).eq("status", "open").select("id").maybeSingle()) : null;
  if (!r) throw new ClientApiError("That request is no longer open.", 404);
  await logClientEvent({ contactId: me.contactId, actorId: me.profileId, actorType: "client", action: "change_canceled", ip });
}

// ── Staff ────────────────────────────────────────────────────────────────────
async function client(actor: Actor, accountId: string) {
  if (!UUID.test(accountId)) throw new Error("Client not found.");
  const a = await loadAccount(accountId);
  await needVisible(actor, a.contact_id);
  return a.contact_id;
}

export async function staffPlan(actor: Actor, accountId: string): Promise<StaffPlan> {
  const contactId = await client(actor, accountId);
  const [plan, d, requests] = await Promise.all([planOf(contactId), details(contactId), requestsOf(contactId)]);
  return { plan, current: d.values, inRedtail: d.inRedtail, requests };
}

export async function savePlan(actor: Actor, accountId: string, b: { phase: unknown; nextReview: string; services: unknown }) {
  const contactId = await client(actor, accountId);
  const phase = [1, 2, 3].includes(b.phase as number) ? (b.phase as number) : null;
  if (b.nextReview && (!/^\d{4}-\d{2}-\d{2}$/.test(b.nextReview) || Number.isNaN(Date.parse(b.nextReview)))) throw new Error("Please pick a date.");
  const services = Array.isArray(b.services) ? SOLUTIONS.map((s) => s.href).filter((h) => (b.services as unknown[]).includes(h)) : [];
  ok(await db().from("client_plan").upsert({ contact_id: contactId, phase, next_review_on: b.nextReview || null, services, updated_by: actor.id, updated_at: new Date().toISOString() }));
  await logClientEvent({ contactId, actorId: actor.id, actorType: "staff", action: "plan_changed", details: { phase, next_review_on: b.nextReview || null, services } });
}

/**
 * Finish a request. "done" saves the new details in SIG, and staff make the same change in Redtail,
 * because the next Redtail sync replaces SIG's copy. The login email is not changed here.
 */
export async function decideChange(actor: Actor, accountId: string, id: string, done: boolean, checked: boolean, reply: string) {
  const contactId = await client(actor, accountId);
  if (!UUID.test(id)) throw new Error("Request not found.");
  if (done && !checked) throw new Error("Confirm you checked with the client first.");
  const r = ok(await db().from("client_change_requests").update({ status: done ? "done" : "declined", reply: reply.trim().slice(0, 1000), decided_by: actor.id, decided_at: new Date().toISOString() }).eq("id", id).eq("contact_id", contactId).eq("status", "open").select("changes").maybeSingle());
  if (!r) throw new Error("That request is no longer open.");
  const changes = cleanChanges(r.changes);
  await logClientEvent({ contactId, actorId: actor.id, actorType: "staff", action: done ? "change_done" : "change_declined", details: { request_id: id, fields: Object.keys(changes), identity_checked: done } });
  if (done && Object.keys(changes).length) {
    const { error } = await db().from("contacts").update({ ...changes, updated_at: new Date().toISOString() }).eq("id", contactId);
    if (error) {
      // Not saved, so it must not look finished.
      await db().from("client_change_requests").update({ status: "open", decided_by: null, decided_at: null }).eq("id", id);
      throw new Error("Couldn't save the new details. The request is still open.");
    }
  }
  return contactId;
}

/** Clients with a request waiting. */
export async function openRequests(contactIds: string[]): Promise<Set<string>> {
  if (!contactIds.length) return new Set();
  const { data, error } = await db().from("client_change_requests").select("contact_id").eq("status", "open").in("contact_id", contactIds);
  if (error) {
    if (notReady(error)) return new Set();
    throw error;
  }
  return new Set((data ?? []).map((r) => r.contact_id as string));
}
