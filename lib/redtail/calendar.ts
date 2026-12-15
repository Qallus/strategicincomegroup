// Redtail calendar → booking availability. SERVER ONLY.
//
// Redtail is SIG's main calendar, so by default a planner's Redtail activities block booking slots
// (like Outlook busy time). Read-only: nothing is ever written to Redtail from here.
//
//   GET /lists/database_users             → match each staff member to their Redtail user (by email)
//   GET /activities?start_date&end_date   → activities in the window; an activity blocks a planner's
//                                           time when that planner is on it (attendee or owner)
//
// Only runs against Redtail PRODUCTION: Development holds test data that must never hide real
// openings. Errors never fail a booking page; they log and fall back to the other calendars.
// Field names are read defensively because Redtail's reply shapes aren't published; once
// Production is connected, /api/admin/redtail/calendar-check confirms them (counts only).
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { redtailConfig, redtailGet, type RedtailConfig } from "./client";

type Json = Record<string, unknown>;
type Block = { start_at: string; end_at: string; status: "confirmed" };

const db = () => createSupabaseAdminClient();
const TTL = 60_000;
const busyCache = new Map<string, { at: number; blocks: Block[] }>();
let usersCache: { at: number; users: RedtailUser[] } | null = null;

export type RedtailUser = { id: number; name: string; emails: string[] };

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && /^\d+$/.test(v) ? Number(v) : NaN);

/** Production Redtail with a UserKey, else null (no Redtail blocking). */
async function productionConfig(): Promise<RedtailConfig | null> {
  try {
    const cfg = await redtailConfig();
    return cfg.environment === "production" && cfg.userKey ? cfg : null;
  } catch {
    return null;
  }
}

/** Every login in SIG's Redtail database (id, name, emails). Cached for 10 minutes. */
export async function redtailUsers(cfgIn?: RedtailConfig): Promise<RedtailUser[]> {
  if (usersCache && Date.now() - usersCache.at < 600_000) return usersCache.users;
  const cfg = cfgIn ?? (await redtailConfig());
  const users: RedtailUser[] = [];
  for (let page = 1; page <= 10; page++) {
    const r = await redtailGet<Json>("/lists/database_users", { page }, cfg, "userkey", { pagesize: "200" });
    const list = (Object.values(r).find(Array.isArray) as Json[] | undefined) ?? [];
    for (const u of list) {
      const id = num(u.id ?? u.user_id);
      if (!Number.isFinite(id) || u.deleted === true) continue;
      const name = str(u.name) || [str(u.first_name), str(u.last_name)].filter(Boolean).join(" ");
      const emails = [u.email, u.email_address, u.username, u.login]
        .map((e) => str(e).toLowerCase())
        .filter((e) => e.includes("@"));
      users.push({ id, name, emails });
    }
    if (list.length < 200) break;
  }
  usersCache = { at: Date.now(), users };
  return users;
}

/** The staff member's Redtail user id: saved, else matched by email (and saved). Null when unknown. */
export async function redtailUserIdFor(profileId: string, cfg?: RedtailConfig): Promise<number | null> {
  const { data, error } = await db()
    .from("employee_profiles")
    .select("id, email, account_email, full_name, redtail_user_id")
    .eq("profile_id", profileId)
    .maybeSingle();
  if (error || !data) return null; // includes "column doesn't exist yet"
  if (typeof data.redtail_user_id === "number") return data.redtail_user_id;
  const { data: acct } = await db().from("profiles").select("email").eq("id", profileId).maybeSingle();
  const mine = [data.email, data.account_email, acct?.email].map((e) => str(e).toLowerCase()).filter(Boolean);
  if (!mine.length) return null;
  const match = (await redtailUsers(cfg)).find((u) => u.emails.some((e) => mine.includes(e)));
  if (!match) return null;
  await db().from("employee_profiles").update({ redtail_user_id: match.id }).eq("id", data.id);
  return match.id;
}

/** People on an activity (Redtail user ids): attendees that are users, plus its owner. */
function activityUserIds(a: Json): number[] {
  const ids: number[] = [];
  const attendees = Array.isArray(a.attendees) ? (a.attendees as Json[]) : [];
  for (const p of attendees) {
    const type = str(p.type ?? p.attendee_type).toLowerCase();
    if (type && !type.includes("user")) continue; // contacts / teams aren't SIG staff
    const id = num(p.user_id ?? p.database_user_id ?? (type ? p.id : undefined));
    if (Number.isFinite(id)) ids.push(id);
  }
  for (const k of ["user_id", "owner_id", "assigned_to_id", "database_user_id"]) {
    const id = num(a[k]);
    if (Number.isFinite(id)) ids.push(id);
  }
  return ids;
}

/** Redtail time → ISO. Times without an offset are taken as Arizona time (SIG's offices). */
function toIso(v: unknown): string | null {
  const s = str(v);
  if (!s) return null;
  const withZone = /[zZ]|[+-]\d{2}:?\d{2}$/.test(s) ? s : `${s.length <= 10 ? `${s}T00:00:00` : s}-07:00`;
  const t = Date.parse(withZone);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

/** The busy blocks a set of activities puts on one Redtail user. All-day items (tasks, reminders) don't block. */
export function activitiesToBlocks(list: Json[], userId: number): Block[] {
  const out: Block[] = [];
  for (const a of list) {
    if (a.deleted === true || a.all_day === true || a.allday === true) continue;
    if (!activityUserIds(a).includes(userId)) continue;
    const start = toIso(a.start_date ?? a.start_at ?? a.start);
    const end = toIso(a.end_date ?? a.end_at ?? a.end);
    if (!start || !end || end <= start) continue;
    out.push({ start_at: start, end_at: end, status: "confirmed" });
  }
  return out;
}

async function activitiesBetween(cfg: RedtailConfig, fromIso: string, toIsoStr: string): Promise<Json[]> {
  const all: Json[] = [];
  const params = { start_date: fromIso.slice(0, 10), end_date: toIsoStr.slice(0, 10) };
  for (let page = 1; page <= 10; page++) {
    const r = await redtailGet<Json>("/activities", { ...params, page }, cfg, "userkey", { pagesize: "200" });
    const list = (Object.values(r).find(Array.isArray) as Json[] | undefined) ?? [];
    all.push(...list);
    if (list.length < 200) break;
  }
  return all;
}

/**
 * A planner's Redtail busy time in a window, as pseudo-bookings for the slot engine.
 * [] when: Redtail isn't on Production, they switched Redtail checking off, or they have no Redtail login.
 */
export async function redtailBusy(profileId: string | null, fromIso: string, toIsoStr: string): Promise<Block[]> {
  if (!profileId) return [];
  try {
    const cfg = await productionConfig();
    if (!cfg) return [];
    const { staffBookingSettings } = await import("@/lib/booking/schedule");
    if (!(await staffBookingSettings(profileId)).checkRedtail) return [];
    const key = `${profileId}|${fromIso}|${toIsoStr}`;
    const hit = busyCache.get(key);
    if (hit && Date.now() - hit.at < TTL) return hit.blocks;
    const userId = await redtailUserIdFor(profileId, cfg);
    if (userId === null) return [];
    const blocks = activitiesToBlocks(await activitiesBetween(cfg, fromIso, toIsoStr), userId);
    busyCache.set(key, { at: Date.now(), blocks });
    return blocks;
  } catch (e) {
    console.error("[redtail] calendar lookup failed; using the other calendars only", e instanceof Error ? e.message : e);
    return [];
  }
}

/**
 * For admins after Production is connected: does the calendar read work? Counts and field NAMES
 * only, never activity subjects, notes or client names.
 */
export async function redtailCalendarCheck() {
  const cfg = await redtailConfig();
  const users = await redtailUsers(cfg);
  const { data: staff } = await db().from("employee_profiles").select("full_name, profile_id, redtail_user_id").not("profile_id", "is", null);
  const matched: { name: string; redtailUserId: number | null }[] = [];
  for (const s of staff ?? []) {
    matched.push({ name: String(s.full_name ?? ""), redtailUserId: await redtailUserIdFor(String(s.profile_id), cfg).catch(() => null) });
  }
  const now = new Date();
  const list = await activitiesBetween(cfg, now.toISOString(), new Date(now.getTime() + 14 * 86_400_000).toISOString());
  const fieldNames = Array.from(new Set(list.flatMap((a) => Object.keys(a)))).sort();
  const attendeeFields = Array.from(new Set(list.flatMap((a) => (Array.isArray(a.attendees) ? (a.attendees as Json[]).flatMap((p) => Object.keys(p)) : [])))).sort();
  return {
    environment: cfg.environment,
    redtailUsers: users.length,
    staff: matched,
    activitiesNext14Days: list.length,
    blockingPerStaff: matched.map((m) => ({ name: m.name, blocks: m.redtailUserId === null ? 0 : activitiesToBlocks(list, m.redtailUserId).length })),
    fieldNames,
    attendeeFields,
    blocksOnlyInProduction: cfg.environment !== "production",
  };
}
