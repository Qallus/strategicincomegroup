import { errorMessage } from "@/lib/errors";
import "server-only";

import { getTemplateMapping, renderTemplate, sendTemplateEmail } from "@/lib/email/templates";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  EMAIL_STATUSES, GIFT_STATUSES, addDays, azNow, matchRule, nextBirthday, prettyBirthday,
  type BirthdayEvent, type BirthdayRule, type BirthdaySettings, type ContactFacts, type GiftStatus, type SendStatus,
} from "@/lib/birthdays/shared";

// Client birthdays. Every hour (scripts/birthday-cron.mjs → /api/admin/birthdays):
//   1. plan   — for each client whose birthday is within `horizon_days`, create or refresh this
//               year's event from the first matching rule (email / text / mailed gift + dates).
//               Events staff or an AI edited (`overridden`) are left alone, and nothing already
//               sent or under way is changed.
//   2. send   — at or after `send_hour` Arizona time, send emails and texts that are due.
//   3. remind — alert staff when a gift's mail-by date is within 3 days and it isn't ordered.
// Who is a client: contacts of type 'contact', status active/converted, with a date of birth
// and no date of death. Email needs email_opt_in; text needs sms_opt_in (and no STOP).

type Db = ReturnType<typeof createSupabaseAdminClient>;
type Json = Record<string, unknown>;

type ContactRow = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  phone: string | null;
  status: string;
  type: string;
  tags: string[] | null;
  date_of_birth: string | null;
  date_of_death: string | null;
  marital_status: string | null;
  email_opt_in: boolean;
  sms_opt_in: boolean;
  custom_fields: Json | null;
};

const CONTACT_COLS =
  "id, first_name, last_name, email, phone, status, type, tags, date_of_birth, date_of_death, marital_status, email_opt_in, sms_opt_in, custom_fields";

const redtailOf = (c: Pick<ContactRow, "custom_fields">) => ((c.custom_fields ?? {}) as { redtail?: Json }).redtail ?? {};
const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

export function factsOf(c: ContactRow): ContactFacts {
  const r = redtailOf(c);
  return { category: text(r.category), status: text(r.status), marital_status: c.marital_status, tags: c.tags ?? [] };
}

/** Merge fields for the birthday email/text. */
export function birthdayMergeData(c: ContactRow, ev: Pick<BirthdayEvent, "birthday_on" | "age_turning">) {
  const r = redtailOf(c);
  const nickname = text(r.nickname);
  const family = (r.family ?? null) as Json | null;
  return {
    first_name: c.first_name ?? "",
    last_name: c.last_name ?? "",
    full_name: [c.first_name, c.last_name].filter(Boolean).join(" "),
    // Redtail's nickname when it looks like a name (test data has placeholders like "???").
    preferred_name: (nickname && /^[\p{L}][\p{L} .'-]*$/u.test(nickname) ? nickname : c.first_name) ?? "",
    birthday: prettyBirthday(ev.birthday_on),
    age_turning: ev.age_turning ? String(ev.age_turning) : "",
    advisor_name: text(r.servicing_advisor) ?? "Your team",
    household_name: text(family?.name) ?? "",
    category: text(r.category) ?? "",
  };
}

// ── Settings & rules ───────────────────────────────────────────────────────

export async function getBirthdaySettings(sb: Db = createSupabaseAdminClient()): Promise<BirthdaySettings> {
  const { data, error } = await sb.from("birthday_settings").select("enabled, send_hour, horizon_days, updated_at").eq("id", 1).maybeSingle();
  if (error) throw error;
  return (data as BirthdaySettings | null) ?? { enabled: true, send_hour: 9, horizon_days: 60 };
}

export async function saveBirthdaySettings(patch: Partial<BirthdaySettings>, actorId?: string | null) {
  const row: Json = { id: 1, updated_at: new Date().toISOString(), updated_by: actorId ?? null };
  if (patch.enabled !== undefined) row.enabled = Boolean(patch.enabled);
  if (patch.send_hour !== undefined) row.send_hour = intIn(patch.send_hour, 0, 23, "Send hour");
  if (patch.horizon_days !== undefined) row.horizon_days = intIn(patch.horizon_days, 7, 120, "Planning window");
  const { error } = await createSupabaseAdminClient().from("birthday_settings").upsert(row);
  if (error) throw error;
  return getBirthdaySettings();
}

export async function listBirthdayRules(sb: Db = createSupabaseAdminClient()): Promise<BirthdayRule[]> {
  const { data, error } = await sb.from("birthday_rules").select("*").order("priority").order("name");
  if (error) throw error;
  return (data ?? []) as BirthdayRule[];
}

function intIn(v: unknown, min: number, max: number, label: string) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${label} must be a whole number from ${min} to ${max}.`);
  return n;
}
const strList = (v: unknown) =>
  (Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : []).map((x) => String(x).trim()).filter(Boolean).slice(0, 50);

/** Create (no id) or update a rule. Only the provided fields change on update. */
export async function saveBirthdayRule(input: Json, actorId?: string | null): Promise<BirthdayRule> {
  const sb = createSupabaseAdminClient();
  const id = text(input.id);
  const row: Json = { updated_at: new Date().toISOString(), updated_by: actorId ?? null };
  const has = (k: string) => k in input && input[k] !== undefined;

  if (has("name") || !id) {
    const name = text(input.name);
    if (!name) throw new Error("Rule name is required.");
    row.name = name.slice(0, 120);
  }
  if (has("enabled")) row.enabled = Boolean(input.enabled);
  if (has("priority")) row.priority = intIn(input.priority, -10000, 10000, "Priority");
  for (const k of ["match_categories", "match_statuses", "match_marital_statuses", "match_tags"]) if (has(k)) row[k] = strList(input[k]);
  if (has("send_email")) row.send_email = Boolean(input.send_email);
  if (has("email_template_id")) {
    const t = text(input.email_template_id);
    if (t) {
      const { data } = await sb.from("email_templates").select("id, status").eq("id", t).maybeSingle();
      if (!data) throw new Error("That email template doesn't exist.");
      if (data.status === "archived") throw new Error("That email template is archived.");
    }
    row.email_template_id = t;
  }
  if (has("email_days_before")) row.email_days_before = intIn(input.email_days_before, 0, 60, "Email days before");
  if (has("send_sms")) row.send_sms = Boolean(input.send_sms);
  if (has("sms_body")) row.sms_body = text(input.sms_body)?.slice(0, 640) ?? null;
  if (has("sms_days_before")) row.sms_days_before = intIn(input.sms_days_before, 0, 60, "Text days before");
  if (has("gift_type")) row.gift_type = text(input.gift_type)?.slice(0, 120) ?? null;
  if (has("gift_days_before")) row.gift_days_before = intIn(input.gift_days_before, 0, 120, "Gift days before");
  if (has("notes")) row.notes = text(input.notes)?.slice(0, 2000) ?? null;

  if (id) {
    const { data: before } = await sb.from("birthday_rules").select("send_sms, sms_body").eq("id", id).maybeSingle();
    if (!before) throw new Error("No birthday rule with that id.");
    const sms = (row.send_sms ?? before.send_sms) as boolean;
    if (sms && !((row.sms_body ?? before.sms_body) as string | null)) throw new Error("Add the text message (sms_body) before turning texts on.");
    const { data, error } = await sb.from("birthday_rules").update(row).eq("id", id).select("*").single();
    if (error) throw error;
    return data as BirthdayRule;
  }
  if (row.send_sms && !row.sms_body) throw new Error("Add the text message (sms_body) before turning texts on.");
  const { data, error } = await sb.from("birthday_rules").insert(row).select("*").single();
  if (error) throw error;
  return data as BirthdayRule;
}

export async function deleteBirthdayRule(id: string) {
  const sb = createSupabaseAdminClient();
  const { data, error } = await sb.from("birthday_rules").delete().eq("id", id).select("*").maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("No birthday rule with that id.");
  return data as BirthdayRule;
}

// ── Events ─────────────────────────────────────────────────────────────────

export type EventWithContact = BirthdayEvent & {
  contact: { id: string; name: string; email: string | null; phone: string | null; category: string | null; marital_status: string | null } | null;
};

export async function listBirthdayEvents(opts: { from?: string; to?: string; contactId?: string; limit?: number } = {}): Promise<EventWithContact[]> {
  const sb = createSupabaseAdminClient();
  const { today } = azNow();
  let q = sb
    .from("birthday_events")
    .select("*, contacts(id, first_name, last_name, email, phone, marital_status, custom_fields)")
    .order("birthday_on")
    .limit(Math.min(opts.limit ?? 500, 1000));
  if (opts.contactId) q = q.eq("contact_id", opts.contactId);
  else q = q.gte("birthday_on", opts.from ?? addDays(today, -14)).lte("birthday_on", opts.to ?? addDays(today, 120));
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []).map((row) => {
    const { contacts: c, ...ev } = row as BirthdayEvent & { contacts: (ContactRow & { custom_fields: Json | null }) | null };
    return {
      ...(ev as BirthdayEvent),
      contact: c
        ? {
            id: c.id,
            name: [c.first_name, c.last_name].filter(Boolean).join(" ") || c.email || "Unnamed",
            email: c.email,
            phone: c.phone,
            category: text(redtailOf(c).category),
            marital_status: c.marital_status,
          }
        : null,
    };
  });
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const dateOrNull = (v: unknown, label: string) => {
  const t = text(v);
  if (!t) return null;
  if (!DATE.test(t)) throw new Error(`${label} must be a date like 2026-12-01.`);
  return t;
};

/** Staff / AI edit of one birthday. Marks it overridden so planning leaves it alone. */
export async function updateBirthdayEvent(id: string, input: Json, actorId?: string | null): Promise<BirthdayEvent> {
  const sb = createSupabaseAdminClient();
  const { data: before, error: e0 } = await sb.from("birthday_events").select("*").eq("id", id).maybeSingle();
  if (e0) throw e0;
  if (!before) throw new Error("No birthday event with that id.");
  const has = (k: string) => k in input && input[k] !== undefined;
  const row: Json = { overridden: true, updated_by: actorId ?? null, updated_at: new Date().toISOString() };

  const status = (k: string, allowed: readonly string[]) => {
    const v = text(input[k]);
    if (!v || !allowed.includes(v)) throw new Error(`${k} must be one of: ${allowed.join(", ")}.`);
    return v;
  };
  if (has("email_status")) {
    row.email_status = status("email_status", ["pending", "skipped", "off"]);
    if (row.email_status === "pending") row.email_error = null;
  }
  if (has("email_scheduled_for")) row.email_scheduled_for = dateOrNull(input.email_scheduled_for, "Email date");
  if (has("email_template_id")) row.email_template_id = text(input.email_template_id);
  if (has("sms_status")) {
    row.sms_status = status("sms_status", ["pending", "skipped", "off"]);
    if (row.sms_status === "pending") row.sms_error = null;
  }
  if (has("sms_body")) row.sms_body = text(input.sms_body)?.slice(0, 640) ?? null;
  if (has("sms_scheduled_for")) row.sms_scheduled_for = dateOrNull(input.sms_scheduled_for, "Text date");
  if (has("gift_type")) row.gift_type = text(input.gift_type)?.slice(0, 120) ?? null;
  if (has("gift_status")) row.gift_status = status("gift_status", GIFT_STATUSES);
  if (has("gift_mail_by")) row.gift_mail_by = dateOrNull(input.gift_mail_by, "Mail-by date");
  if (has("gift_mailed_on")) row.gift_mailed_on = dateOrNull(input.gift_mailed_on, "Mailed date");
  if (has("gift_tracking")) row.gift_tracking = text(input.gift_tracking)?.slice(0, 200) ?? null;
  if (has("notes")) row.notes = text(input.notes)?.slice(0, 2000) ?? null;

  if (row.email_status === "pending" && !(row.email_scheduled_for ?? before.email_scheduled_for)) row.email_scheduled_for = azNow().today;
  if (row.sms_status === "pending" && !((row.sms_body ?? before.sms_body) as string | null)) throw new Error("Add the text message (sms_body) first.");
  if (row.sms_status === "pending" && !(row.sms_scheduled_for ?? before.sms_scheduled_for)) row.sms_scheduled_for = azNow().today;
  // Adding a gift by hand starts it at "to order"; marking it mailed records today if no date given.
  if (row.gift_type && !has("gift_status") && before.gift_status === "none") row.gift_status = "planned";
  if (row.gift_status === "mailed" && !(row.gift_mailed_on ?? before.gift_mailed_on)) row.gift_mailed_on = azNow().today;

  const { data, error } = await sb.from("birthday_events").update(row).eq("id", id).select("*").single();
  if (error) throw error;
  return data as BirthdayEvent;
}

// ── Plan / send / remind ───────────────────────────────────────────────────

export type RunResult = {
  ok: boolean;
  disabled?: boolean;
  today: string;
  planned: { created: number; refreshed: number };
  email: { sent: number; skipped: number; failed: number };
  sms: { sent: number; skipped: number; failed: number };
  giftsDueSoon: number;
  errors: string[];
};

async function loadClients(sb: Db): Promise<ContactRow[]> {
  const out: ContactRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb
      .from("contacts")
      .select(CONTACT_COLS)
      .eq("type", "contact")
      .in("status", ["active", "converted"])
      .not("date_of_birth", "is", null)
      .is("date_of_death", null)
      .range(from, from + 999);
    if (error) throw error;
    out.push(...((data ?? []) as ContactRow[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

function planFor(rule: BirthdayRule | null, birthdayOn: string) {
  if (!rule) {
    return { rule_id: null, rule_name: null, email_status: "off", email_template_id: null, email_scheduled_for: null, sms_status: "off", sms_body: null, sms_scheduled_for: null, gift_type: null, gift_status: "none", gift_mail_by: null };
  }
  return {
    rule_id: rule.id,
    rule_name: rule.name,
    email_status: rule.send_email ? "pending" : "off",
    email_template_id: rule.email_template_id,
    email_scheduled_for: rule.send_email ? addDays(birthdayOn, -rule.email_days_before) : null,
    sms_status: rule.send_sms && rule.sms_body ? "pending" : "off",
    sms_body: rule.send_sms ? rule.sms_body : null,
    sms_scheduled_for: rule.send_sms ? addDays(birthdayOn, -rule.sms_days_before) : null,
    gift_type: rule.gift_type,
    gift_status: rule.gift_type ? "planned" : "none",
    gift_mail_by: rule.gift_type ? addDays(birthdayOn, -rule.gift_days_before) : null,
  };
}

async function plan(sb: Db, settings: BirthdaySettings, today: string, result: RunResult) {
  const rules = (await listBirthdayRules(sb)).filter((r) => r.enabled);
  const horizonEnd = addDays(today, settings.horizon_days);
  const clients = (await loadClients(sb))
    .map((c) => ({ c, next: nextBirthday(c.date_of_birth!, today) }))
    .filter(({ next }) => next.on <= horizonEnd);
  if (!clients.length) return;

  const existing = new Map<string, BirthdayEvent>();
  for (let i = 0; i < clients.length; i += 200) {
    const ids = clients.slice(i, i + 200).map(({ c }) => c.id);
    const { data, error } = await sb.from("birthday_events").select("*").in("contact_id", ids).gte("birthday_on", today);
    if (error) throw error;
    for (const e of (data ?? []) as BirthdayEvent[]) existing.set(`${e.contact_id}:${e.birthday_year}`, e);
  }

  const inserts: Json[] = [];
  for (const { c, next } of clients) {
    const p = planFor(matchRule(rules, factsOf(c)), next.on);
    const ev = existing.get(`${c.id}:${next.year}`);
    if (!ev) {
      if (!p.rule_id) continue; // no rule matches: nothing to plan
      inserts.push({ contact_id: c.id, birthday_year: next.year, birthday_on: next.on, age_turning: next.age, ...p });
      continue;
    }
    if (ev.overridden) continue;
    // Refresh from the current rules, but never touch anything sent or under way.
    const patch: Json = {};
    const untouched = (s: SendStatus) => s === "pending" || s === "off";
    if (ev.rule_id !== p.rule_id) Object.assign(patch, { rule_id: p.rule_id, rule_name: p.rule_name });
    if (untouched(ev.email_status)) {
      for (const k of ["email_status", "email_template_id", "email_scheduled_for"] as const) if (ev[k] !== p[k]) patch[k] = p[k];
    }
    if (untouched(ev.sms_status)) {
      for (const k of ["sms_status", "sms_body", "sms_scheduled_for"] as const) if (ev[k] !== p[k]) patch[k] = p[k];
    }
    if (ev.gift_status === "none" || ev.gift_status === "planned") {
      for (const k of ["gift_type", "gift_status", "gift_mail_by"] as const) if (ev[k] !== p[k]) patch[k] = p[k];
    }
    if (Object.keys(patch).length) {
      const { error } = await sb.from("birthday_events").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", ev.id);
      if (error) throw error;
      result.planned.refreshed++;
    }
  }
  for (let i = 0; i < inserts.length; i += 200) {
    const { error } = await sb.from("birthday_events").upsert(inserts.slice(i, i + 200), { onConflict: "contact_id,birthday_year", ignoreDuplicates: true });
    if (error) throw error;
  }
  result.planned.created += inserts.length;
}

async function contactFor(sb: Db, id: string) {
  const { data } = await sb.from("contacts").select(CONTACT_COLS).eq("id", id).maybeSingle();
  const c = data as ContactRow | null;
  if (!c) return null;
  // A portal client can turn birthday greetings off for themselves. A failed lookup counts as off.
  const { data: off, error } = await sb.from("client_alert_choices").select("channel").eq("contact_id", id).eq("topic", "greetings").eq("is_on", false);
  const failed = error && !["42P01", "PGRST205"].includes(error.code);
  const no = (channel: string) => failed || Boolean(off?.some((r) => r.channel === channel));
  return { ...c, email_opt_in: c.email_opt_in && !no("email"), sms_opt_in: c.sms_opt_in && !no("sms") };
}

/** Why this contact can't be sent to right now, or null. */
function blocked(c: ContactRow | null, channel: "email" | "sms") {
  if (!c) return "Contact no longer exists.";
  if (c.date_of_death) return "Contact has a date of death.";
  if (!["active", "converted"].includes(c.status)) return `Contact is ${c.status}.`;
  if (channel === "email" && !c.email) return "No email address.";
  if (channel === "email" && !c.email_opt_in) return "Email opt-in is off.";
  if (channel === "sms" && !c.phone) return "No phone number.";
  if (channel === "sms" && !c.sms_opt_in) return "SMS opt-in is off.";
  return null;
}

async function sendDue(sb: Db, today: string, result: RunResult) {
  const mapping = await getTemplateMapping("client_birthday").catch(() => null);
  const defaultTemplate = mapping?.enabled ? (mapping.template_id as string | null) : null;
  const done = (id: string, patch: Json) => sb.from("birthday_events").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id);

  // Emails
  const { data: emails, error: e1 } = await sb.from("birthday_events").select("*").eq("email_status", "pending").lte("email_scheduled_for", today).limit(500);
  if (e1) throw e1;
  for (const ev of (emails ?? []) as BirthdayEvent[]) {
    if (ev.birthday_on < today) {
      await done(ev.id, { email_status: "skipped", email_error: "The birthday passed before it could send." });
      result.email.skipped++;
      continue;
    }
    const c = await contactFor(sb, ev.contact_id);
    const why = blocked(c, "email") ?? (!(ev.email_template_id ?? defaultTemplate) ? "No birthday template (Emails → Automations → Client birthday)." : null);
    if (why) {
      await done(ev.id, { email_status: "skipped", email_error: why });
      result.email.skipped++;
      continue;
    }
    try {
      const sent = await sendTemplateEmail({
        templateId: (ev.email_template_id ?? defaultTemplate)!,
        recipient: { email: c!.email!, first_name: c!.first_name, last_name: c!.last_name, phone: c!.phone, merge_data: birthdayMergeData(c!, ev) },
      });
      if (sent.skipped) {
        await done(ev.id, { email_status: "failed", email_error: sent.reason ?? "Email isn't configured." });
        result.email.failed++;
      } else {
        await done(ev.id, { email_status: "sent", email_sent_at: new Date().toISOString(), email_error: null, email_log_id: (sent.log as { id?: string } | undefined)?.id ?? null });
        result.email.sent++;
      }
    } catch (error) {
      await done(ev.id, { email_status: "failed", email_error: (error instanceof Error ? error.message : "Send failed.").slice(0, 500) });
      result.email.failed++;
    }
  }

  // Texts
  const { data: texts, error: e2 } = await sb.from("birthday_events").select("*").eq("sms_status", "pending").lte("sms_scheduled_for", today).limit(500);
  if (e2) throw e2;
  if (texts?.length) {
    const { sendSms } = await import("@/lib/twilio/sms");
    const { toE164 } = await import("@/lib/sms/contacts");
    for (const ev of texts as BirthdayEvent[]) {
      if (ev.birthday_on < today) {
        await done(ev.id, { sms_status: "skipped", sms_error: "The birthday passed before it could send." });
        result.sms.skipped++;
        continue;
      }
      const c = await contactFor(sb, ev.contact_id);
      const why = blocked(c, "sms") ?? (!ev.sms_body ? "No text message set." : null);
      if (why) {
        await done(ev.id, { sms_status: "skipped", sms_error: why });
        result.sms.skipped++;
        continue;
      }
      try {
        const to = toE164(c!.phone!.replace(/\s*x\d+$/i, "")) || c!.phone!;
        await sendSms({ to, body: renderTemplate(ev.sms_body!, birthdayMergeData(c!, ev)) });
        await done(ev.id, { sms_status: "sent", sms_sent_at: new Date().toISOString(), sms_error: null });
        result.sms.sent++;
      } catch (error) {
        await done(ev.id, { sms_status: "failed", sms_error: (error instanceof Error ? error.message : "Send failed.").slice(0, 500) });
        result.sms.failed++;
      }
    }
  }
}

async function remindGifts(sb: Db, today: string, result: RunResult) {
  const { data, error } = await sb
    .from("birthday_events")
    .select("id, gift_type, gift_mail_by")
    .eq("gift_status", "planned")
    .lte("gift_mail_by", addDays(today, 3))
    .gte("birthday_on", today);
  if (error) throw error;
  result.giftsDueSoon = data?.length ?? 0;
  if (!result.giftsDueSoon) return;
  const { raiseAlert } = await import("@/lib/notifications/alerts");
  await raiseAlert({
    severity: "warning",
    category: "birthdays",
    title: `${result.giftsDueSoon} birthday gift${result.giftsDueSoon === 1 ? "" : "s"} to mail`,
    message: "Gift mail-by dates are within 3 days and not ordered yet. Clients → Birthdays.",
    audience: "admins",
    href: "/dashboard/birthdays",
    dedupeKey: "birthday_gifts_due",
    dedupeHours: 20,
  });
}

export async function runBirthdays(opts: { now?: Date; force?: boolean } = {}): Promise<RunResult> {
  const sb = createSupabaseAdminClient();
  const { today, hour } = azNow(opts.now);
  const result: RunResult = { ok: true, today, planned: { created: 0, refreshed: 0 }, email: { sent: 0, skipped: 0, failed: 0 }, sms: { sent: 0, skipped: 0, failed: 0 }, giftsDueSoon: 0, errors: [] };
  const settings = await getBirthdaySettings(sb);
  if (!settings.enabled) return { ...result, disabled: true };

  for (const [step, fn] of [
    ["plan", () => plan(sb, settings, today, result)],
    ["send", () => (opts.force || hour >= settings.send_hour ? sendDue(sb, today, result) : Promise.resolve())],
    ["remind", () => remindGifts(sb, today, result)],
  ] as const) {
    try {
      await fn();
    } catch (error) {
      result.ok = false;
      result.errors.push(`${step}: ${errorMessage(error)}`);
    }
  }
  return result;
}

/** Everything the Birthdays page needs. */
export async function birthdayOverview() {
  const sb = createSupabaseAdminClient();
  const [settings, rules, events, templates, facets] = await Promise.all([
    getBirthdaySettings(sb),
    listBirthdayRules(sb),
    listBirthdayEvents(),
    sb.from("email_templates").select("id, name, status, category").neq("status", "archived").order("name"),
    sb.from("contacts").select("category:custom_fields->redtail->>category, rstatus:custom_fields->redtail->>status, marital_status, tags").eq("type", "contact").limit(5000),
  ]);
  const uniq = (xs: (string | null | undefined)[]) => [...new Set(xs.map((x) => (x ?? "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const rows = (facets.data ?? []) as { category: string | null; rstatus: string | null; marital_status: string | null; tags: string[] | null }[];
  const mapping = await getTemplateMapping("client_birthday").catch(() => null);
  return {
    settings,
    rules,
    events,
    templates: (templates.data ?? []) as { id: string; name: string; status: string; category: string }[],
    defaultTemplateId: mapping?.enabled ? ((mapping.template_id as string | null) ?? null) : null,
    options: {
      categories: uniq(rows.map((r) => r.category)),
      statuses: uniq(rows.map((r) => r.rstatus)),
      maritalStatuses: uniq(rows.map((r) => r.marital_status)),
      tags: uniq(rows.flatMap((r) => r.tags ?? [])),
    },
    statusValues: { email: EMAIL_STATUSES, gift: GIFT_STATUSES },
    today: azNow().today,
  };
}

export type BirthdayOverview = Awaited<ReturnType<typeof birthdayOverview>>;
export type { GiftStatus };
