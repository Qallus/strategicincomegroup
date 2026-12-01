// Client birthdays — shared types and pure helpers (no server imports), used by the
// server logic (lib/birthdays/server.ts), the dashboard and the MCP tools.
// All dates are calendar dates ("YYYY-MM-DD") in Arizona time (America/Phoenix, no DST).

export const BIRTHDAY_TZ = "America/Phoenix";

export const EMAIL_STATUSES = ["pending", "sent", "skipped", "failed", "off"] as const;
export const SMS_STATUSES = EMAIL_STATUSES;
export const GIFT_STATUSES = ["none", "planned", "ordered", "mailed", "delivered", "skipped"] as const;
export type SendStatus = (typeof EMAIL_STATUSES)[number];
export type GiftStatus = (typeof GIFT_STATUSES)[number];

export const STATUS_LABEL: Record<SendStatus, string> = { pending: "Scheduled", sent: "Sent", skipped: "Skipped", failed: "Failed", off: "Off" };
export const GIFT_LABEL: Record<GiftStatus, string> = { none: "No gift", planned: "To order", ordered: "Ordered", mailed: "Mailed", delivered: "Delivered", skipped: "Skipped" };

export type BirthdaySettings = { enabled: boolean; send_hour: number; horizon_days: number; updated_at?: string };

export type BirthdayRule = {
  id: string;
  name: string;
  enabled: boolean;
  priority: number;
  match_categories: string[];
  match_statuses: string[];
  match_marital_statuses: string[];
  match_tags: string[];
  send_email: boolean;
  email_template_id: string | null;
  email_days_before: number;
  send_sms: boolean;
  sms_body: string | null;
  sms_days_before: number;
  gift_type: string | null;
  gift_days_before: number;
  notes: string | null;
  updated_at?: string;
};

export type BirthdayEvent = {
  id: string;
  contact_id: string;
  birthday_year: number;
  birthday_on: string;
  age_turning: number | null;
  rule_id: string | null;
  rule_name: string | null;
  email_status: SendStatus;
  email_template_id: string | null;
  email_scheduled_for: string | null;
  email_sent_at: string | null;
  email_error: string | null;
  sms_status: SendStatus;
  sms_body: string | null;
  sms_scheduled_for: string | null;
  sms_sent_at: string | null;
  sms_error: string | null;
  gift_type: string | null;
  gift_status: GiftStatus;
  gift_mail_by: string | null;
  gift_mailed_on: string | null;
  gift_tracking: string | null;
  notes: string | null;
  overridden: boolean;
  updated_at: string;
};

/** What a rule is matched against. */
export type ContactFacts = { category: string | null; status: string | null; marital_status: string | null; tags: string[] };

// ── Dates ──────────────────────────────────────────────────────────────────

/** Today (and the hour) in Arizona. */
export function azNow(now = new Date()) {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: BIRTHDAY_TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const get = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  return { today: `${get("year")}-${get("month")}-${get("day")}`, hour: Number(get("hour")) % 24 };
}

const toUtc = (d: string) => new Date(`${d}T00:00:00Z`);
const fmt = (d: Date) => d.toISOString().slice(0, 10);
const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

export function addDays(date: string, days: number) {
  const d = toUtc(date);
  d.setUTCDate(d.getUTCDate() + days);
  return fmt(d);
}

export function daysBetween(from: string, to: string) {
  return Math.round((toUtc(to).getTime() - toUtc(from).getTime()) / 86_400_000);
}

/** The birthday in a given year; Feb 29 falls on Feb 28 in non-leap years. */
export function birthdayInYear(dob: string, year: number) {
  const [, m, d] = dob.split("-").map(Number);
  const day = m === 2 && d === 29 && !isLeap(year) ? 28 : d;
  return `${year}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** The next birthday on or after `today`, with the age the person turns. */
export function nextBirthday(dob: string, today: string) {
  const year = Number(today.slice(0, 4));
  let on = birthdayInYear(dob, year);
  if (on < today) on = birthdayInYear(dob, year + 1);
  const y = Number(on.slice(0, 4));
  return { on, year: y, age: y - Number(dob.slice(0, 4)) };
}

/** "December 2" */
export function prettyBirthday(date: string) {
  return toUtc(date).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
}

// ── Rules ──────────────────────────────────────────────────────────────────

const norm = (v: string | null | undefined) => (v ?? "").trim().toLowerCase();
const inList = (list: string[], v: string | null) => !list.length || list.some((x) => norm(x) === norm(v));

/** The first enabled rule (lowest priority number) whose every non-empty filter matches. */
export function matchRule(rules: BirthdayRule[], f: ContactFacts): BirthdayRule | null {
  const sorted = [...rules].filter((r) => r.enabled).sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name));
  for (const r of sorted) {
    if (!inList(r.match_categories, f.category)) continue;
    if (!inList(r.match_statuses, f.status)) continue;
    if (!inList(r.match_marital_statuses, f.marital_status)) continue;
    if (r.match_tags.length && !r.match_tags.some((t) => f.tags.some((x) => norm(x) === norm(t)))) continue;
    return r;
  }
  return null;
}

/** Plain-English summary of what a rule does, for lists and the MCP. */
export function describeRule(r: BirthdayRule) {
  const who = [
    r.match_categories.length ? `category ${r.match_categories.join(" / ")}` : null,
    r.match_statuses.length ? `status ${r.match_statuses.join(" / ")}` : null,
    r.match_marital_statuses.length ? r.match_marital_statuses.join(" / ") : null,
    r.match_tags.length ? `tagged ${r.match_tags.join(" / ")}` : null,
  ].filter(Boolean);
  const what = [
    r.send_email ? `email ${r.email_days_before === 0 ? "on the day" : `${r.email_days_before} day${r.email_days_before === 1 ? "" : "s"} before`}` : null,
    r.send_sms ? `text ${r.sms_days_before === 0 ? "on the day" : `${r.sms_days_before} day${r.sms_days_before === 1 ? "" : "s"} before`}` : null,
    r.gift_type ? `${r.gift_type} mailed by ${r.gift_days_before} days before` : null,
  ].filter(Boolean);
  return `${who.length ? who.join(", ") : "Every client"} → ${what.length ? what.join(" + ") : "nothing"}`;
}
