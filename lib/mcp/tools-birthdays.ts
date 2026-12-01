// Client birthdays — the same data and rules as Dashboard → Clients → Birthdays
// (lib/birthdays/server.ts): settings, rules (who gets an email / text / mailed gift, and how
// many days before), each client's birthday this year (statuses, dates, gift tracking) and the
// birthday email content. Contacts area (same roles that manage contacts).
import {
  birthdayOverview, deleteBirthdayRule, getBirthdaySettings, listBirthdayEvents, listBirthdayRules,
  saveBirthdayRule, saveBirthdaySettings, updateBirthdayEvent, type EventWithContact,
} from "@/lib/birthdays/server";
import { GIFT_STATUSES, addDays, azNow, describeRule, type BirthdayRule } from "@/lib/birthdays/shared";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { bool, id, int, need, obj, pickDefined, s, str, strArr, strEnum, type Json, type McpTool } from "./types";

const presentRule = (r: BirthdayRule) => ({ ...r, summary: describeRule(r) });

const presentEvent = (e: EventWithContact) => ({
  id: e.id,
  client: e.contact?.name ?? null,
  contact_id: e.contact_id,
  category: e.contact?.category ?? null,
  marital_status: e.contact?.marital_status ?? null,
  birthday_on: e.birthday_on,
  age_turning: e.age_turning,
  rule: e.rule_name,
  email: { status: e.email_status, scheduled_for: e.email_scheduled_for, sent_at: e.email_sent_at, error: e.email_error, template_id: e.email_template_id },
  text: { status: e.sms_status, scheduled_for: e.sms_scheduled_for, sent_at: e.sms_sent_at, error: e.sms_error, body: e.sms_body },
  gift: { type: e.gift_type, status: e.gift_status, mail_by: e.gift_mail_by, mailed_on: e.gift_mailed_on, tracking: e.gift_tracking },
  notes: e.notes,
  edited_by_hand: e.overridden,
});

const RULE_FIELDS = {
  name: str("Rule name, e.g. 'AAA clients: gift + email'"),
  enabled: bool("On/off"),
  priority: int("Lower number wins when several rules match (the catch-all 'All clients' is 1000)", -10000, 10000),
  match_categories: strArr("Redtail categories this rule applies to, e.g. ['AAA Client']. Empty = any. See sig_birthdays_overview → options.categories for the exact names."),
  match_statuses: strArr("Redtail statuses, e.g. ['Active Client']. Empty = any."),
  match_marital_statuses: strArr("Marital statuses, e.g. ['Married']. Empty = any."),
  match_tags: strArr("SIG contact tags; matches if the contact has any of them. Empty = any."),
  send_email: bool("Send the birthday email"),
  email_template_id: str("Email template id; '' = the default 'Client birthday' template"),
  email_days_before: int("Send the email this many days before the birthday (0 = on the day)", 0, 60),
  send_sms: bool("Also send a birthday text (needs sms_body)"),
  sms_body: str("Text message. Merge fields: {{preferred_name}}, {{first_name}}, {{advisor_name}}, {{birthday}}, {{age_turning}}"),
  sms_days_before: int("Send the text this many days before (0 = on the day)", 0, 60),
  gift_type: str("Mailed gift for this rule, e.g. 'Gift basket' ('' = no gift)"),
  gift_days_before: int("Gift must be mailed this many days before the birthday", 0, 120),
  notes: str("Internal notes"),
};

const EVENT_FIELDS = {
  email_status: strEnum(["pending", "skipped", "off"], "pending = (re)schedule, skipped/off = don't send"),
  email_scheduled_for: str("Date the email goes out, YYYY-MM-DD (Arizona)"),
  email_template_id: str("Use a different template for this client only"),
  sms_status: strEnum(["pending", "skipped", "off"], "pending = (re)schedule the text"),
  sms_body: str("Text message for this client"),
  sms_scheduled_for: str("Date the text goes out, YYYY-MM-DD"),
  gift_type: str("Gift for this client ('' = none)"),
  gift_status: strEnum(GIFT_STATUSES, "none / planned (to order) / ordered / mailed / delivered / skipped"),
  gift_mail_by: str("Mail-by date, YYYY-MM-DD"),
  gift_mailed_on: str("Date it was mailed, YYYY-MM-DD (set automatically to today when marked mailed)"),
  gift_tracking: str("Carrier tracking number or link"),
  notes: str("Notes for this client's birthday"),
};

async function birthdayTemplates() {
  const { data, error } = await createSupabaseAdminClient()
    .from("email_templates")
    .select("id, name, slug, subject, preheader, html_body, text_body, status, category, updated_at")
    .eq("category", "birthday")
    .order("name");
  if (error) throw error;
  return data ?? [];
}

export function birthdayTools(): McpTool[] {
  return [
    {
      name: "sig_birthdays_overview",
      title: "Client birthdays: settings, rules and upcoming",
      description:
        "Client birthday automation. Returns settings (on/off, send hour Arizona time, planning window), the rules in priority order " +
        "(who gets an email / text / mailed gift and how many days before), each client's upcoming birthday with email/text/gift status and dates, " +
        "the email templates, and options (the exact Redtail categories such as 'AAA Client', statuses, marital statuses and tags to use in rules). " +
        "By default every client gets the birthday email 1 day before. `days` limits upcoming birthdays (default 60).",
      risk: "read",
      area: "contacts",
      inputSchema: obj({ days: int("Upcoming window in days (default 60)", 1, 366), contact_id: str("Only this contact's birthdays") }),
      run: async (a) => {
        const o = await birthdayOverview();
        const { today } = azNow();
        const events = s(a.contact_id)
          ? await listBirthdayEvents({ contactId: s(a.contact_id) })
          : o.events.filter((e) => e.birthday_on >= addDays(today, -14) && e.birthday_on <= addDays(today, Number(a.days) || 60));
        return {
          result: {
            today,
            settings: o.settings,
            rules: o.rules.map(presentRule),
            upcoming: events.map(presentEvent),
            gifts_to_mail: events.filter((e) => e.gift_status === "planned").length,
            templates: o.templates,
            default_template_id: o.defaultTemplateId,
            options: o.options,
          },
        };
      },
    },
    {
      name: "sig_birthday_rule_upsert",
      title: "Create or update a birthday rule",
      description:
        "Rules decide what each client gets for their birthday. The first enabled rule (lowest priority number) whose filters all match a client wins; " +
        "empty filters match everyone. Pass `id` to update (only the fields you give change); omit it to create. Example: AAA clients get a mailed gift " +
        "14 days ahead plus the email: { name: 'AAA clients', priority: 10, match_categories: ['AAA Client'], send_email: true, email_days_before: 1, " +
        "gift_type: 'Gift basket', gift_days_before: 14 }. Changes apply to upcoming birthdays on the next hourly run, except ones already sent or edited by hand.",
      risk: "write",
      area: "contacts",
      inputSchema: obj({ id: id("Rule"), ...RULE_FIELDS }),
      run: async (a, caller) => {
        const before = s(a.id) ? (await listBirthdayRules()).find((r) => r.id === s(a.id)) ?? null : null;
        const rule = await saveBirthdayRule(pickDefined(a, ["id", ...Object.keys(RULE_FIELDS)]), caller.profile.id);
        return {
          result: presentRule(rule),
          summary: `${before ? "Updated" : "Created"} birthday rule "${rule.name}": ${describeRule(rule)}`,
          entity: "birthday_rule",
          recordId: rule.id,
          before,
          after: rule,
        };
      },
    },
    {
      name: "sig_birthday_rule_delete",
      title: "Delete a birthday rule",
      description: "Deletes a birthday rule. Clients it covered fall through to the next matching rule (usually 'All clients'). Consider enabled: false instead.",
      risk: "high",
      area: "contacts",
      inputSchema: obj({ id: id("Rule") }, ["id"]),
      preview: async (a) => {
        const rule = (await listBirthdayRules()).find((r) => r.id === need(a, "id"));
        if (!rule) throw new Error("No birthday rule with that id.");
        return { summary: `Delete the birthday rule "${rule.name}" (${describeRule(rule)}).`, details: presentRule(rule), entity: "birthday_rule", recordId: rule.id };
      },
      execute: async (a) => {
        const before = await deleteBirthdayRule(need(a, "id"));
        return { result: { deleted: true, id: before.id }, summary: `Deleted birthday rule "${before.name}"`, entity: "birthday_rule", recordId: before.id, before, after: null };
      },
    },
    {
      name: "sig_birthday_event_update",
      title: "Update one client's birthday",
      description:
        "Change one client's birthday this year: reschedule or skip the email/text, use a different template, add or change a mailed gift and track it " +
        "(gift_status ordered → mailed → delivered, mailed date, tracking). The event id comes from sig_birthdays_overview. Edited birthdays are no longer changed by the rules.",
      risk: "write",
      area: "contacts",
      inputSchema: obj({ id: id("Birthday event"), ...EVENT_FIELDS }, ["id"]),
      run: async (a, caller) => {
        const ev = await updateBirthdayEvent(need(a, "id"), pickDefined(a, Object.keys(EVENT_FIELDS)), caller.profile.id);
        return { result: ev, summary: `Updated birthday ${ev.birthday_on} (email ${ev.email_status}, gift ${ev.gift_status})`, entity: "birthday_event", recordId: ev.id, after: ev };
      },
    },
    {
      name: "sig_birthday_settings_update",
      title: "Birthday automation settings",
      description: "Turn the birthday automation on/off, set the hour (Arizona time, 0–23) emails and texts go out, and how many days ahead birthdays are planned (7–120).",
      risk: "write",
      area: "contacts",
      inputSchema: obj({ enabled: bool("On/off for all birthday emails and texts"), send_hour: int("Hour of day, Arizona time", 0, 23), horizon_days: int("Planning window in days", 7, 120) }),
      run: async (a, caller) => {
        const before = await getBirthdaySettings();
        const after = await saveBirthdaySettings(pickDefined(a, ["enabled", "send_hour", "horizon_days"]) as Json, caller.profile.id);
        return { result: after, summary: `Birthday settings: ${after.enabled ? "on" : "off"}, send at ${after.send_hour}:00 Arizona, ${after.horizon_days}-day window`, entity: "birthday_settings", before, after };
      },
    },
    {
      name: "sig_birthday_templates_get",
      title: "Read the birthday email templates",
      description: "The birthday email templates (category 'birthday'): subject, preheader, HTML and plain-text body. Merge fields: {{preferred_name}}, {{first_name}}, {{last_name}}, {{full_name}}, {{birthday}}, {{age_turning}}, {{advisor_name}}, {{household_name}}, {{category}}.",
      risk: "read",
      area: "contacts",
      inputSchema: obj({}),
      run: async () => ({ result: { templates: await birthdayTemplates() } }),
    },
    {
      name: "sig_birthday_template_update",
      title: "Edit a birthday email template",
      description:
        "Edit the content of a birthday email template (category 'birthday' only; other emails are managed in Dashboard → Emails). Only the fields you give change. " +
        "Active templates are live: the next birthday email uses the new content, so the person confirms first. Keep it warm and compliant (no performance promises).",
      risk: "write",
      area: "contacts",
      openWorld: true,
      inputSchema: obj(
        { id: id("Template"), subject: str("Subject line"), preheader: str("Inbox preview text"), html_body: str("Full HTML body"), text_body: str("Plain-text version") },
        ["id"],
      ),
      escalate: async (a) => {
        const t = (await birthdayTemplates()).find((x) => x.id === s(a.id));
        if (!t) throw new Error("No birthday template with that id (sig_birthday_templates_get).");
        return t.status === "active"
          ? { summary: `Change the live birthday email "${t.name}" (${["subject", "preheader", "html_body", "text_body"].filter((k) => k in a).join(", ")}). The next birthday emails use it.`, details: pickDefined(a, ["subject", "preheader", "text_body"]), entity: "email_template", recordId: t.id }
          : null;
      },
      run: async (a, caller) => {
        const t = (await birthdayTemplates()).find((x) => x.id === need(a, "id"));
        if (!t) throw new Error("No birthday template with that id.");
        const patch = pickDefined(a, ["subject", "preheader", "html_body", "text_body"]);
        if (!Object.keys(patch).length) throw new Error("Nothing to change.");
        if ("subject" in patch && !s(patch.subject)) throw new Error("Subject can't be empty.");
        if ("html_body" in patch && !s(patch.html_body)) throw new Error("HTML body can't be empty.");
        const { data, error } = await createSupabaseAdminClient()
          .from("email_templates")
          .update({ ...patch, updated_by: caller.profile.id, updated_at: new Date().toISOString() })
          .eq("id", t.id)
          .select("id, name, subject, preheader, status, updated_at")
          .single();
        if (error) throw error;
        return { result: data, summary: `Edited birthday email template "${t.name}"`, entity: "email_template", recordId: t.id, before: t, after: data };
      },
    },
  ];
}
