"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Cake, Gift, Loader2, Mail, MessageSquare, Pencil, Play, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FieldSelect } from "@/components/ui/field-select";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useDashboardActionToken } from "@/components/layout/dashboard-action-token";
import {
  GIFT_LABEL, STATUS_LABEL, daysBetween, describeRule, prettyBirthday,
  type BirthdayEvent, type BirthdayRule, type BirthdaySettings, type GiftStatus, type SendStatus,
} from "@/lib/birthdays/shared";
import { cn } from "@/lib/utils";

type EventRow = BirthdayEvent & {
  contact: { id: string; name: string; email: string | null; phone: string | null; category: string | null; marital_status: string | null } | null;
};
type Overview = {
  settings: BirthdaySettings;
  rules: BirthdayRule[];
  events: EventRow[];
  templates: { id: string; name: string; status: string; category: string }[];
  defaultTemplateId: string | null;
  options: { categories: string[]; statuses: string[]; maritalStatuses: string[]; tags: string[] };
  today: string;
};

const HOURS = Array.from({ length: 24 }, (_, h) => ({ value: String(h), label: new Date(Date.UTC(2000, 0, 1, h)).toLocaleTimeString("en-US", { hour: "numeric", timeZone: "UTC" }) }));
const GIFT_OPTIONS = (Object.keys(GIFT_LABEL) as GiftStatus[]).map((v) => ({ value: v, label: GIFT_LABEL[v] }));

const tone = (s: SendStatus | GiftStatus) =>
  s === "sent" || s === "mailed" || s === "delivered"
    ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
    : s === "failed"
      ? "bg-destructive/10 text-destructive"
      : s === "pending" || s === "planned" || s === "ordered"
        ? "bg-primary/10 text-primary"
        : "bg-muted text-muted-foreground";

function Chip({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold", className)}>{children}</span>;
}

const when = (date: string, today: string) => {
  const d = daysBetween(today, date);
  return d === 0 ? "today" : d === 1 ? "tomorrow" : d === -1 ? "yesterday" : d > 0 ? `in ${d} days` : `${-d} days ago`;
};
const short = (date: string | null) => (date ? new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : "—");

export function BirthdaysManager() {
  const actionToken = useDashboardActionToken();
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [running, setRunning] = useState(false);
  const [editEvent, setEditEvent] = useState<EventRow | null>(null);
  const [editRule, setEditRule] = useState<Partial<BirthdayRule> | null>(null);
  const [filter, setFilter] = useState<"all" | "gifts">("all");

  const api = useCallback(
    async (body?: Record<string, unknown>) => {
      const res = await fetch("/api/admin/birthdays", {
        method: body ? "POST" : "GET",
        headers: { "Content-Type": "application/json", "x-sig-action-token": actionToken },
        body: body ? JSON.stringify(body) : undefined,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "Request failed.");
      return json;
    },
    [actionToken],
  );

  const load = useCallback(async () => {
    try {
      setData(await api());
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load birthdays.");
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(body: Record<string, unknown>, ok?: string) {
    try {
      await api(body);
      if (ok) setNotice(ok);
      await load();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't save.");
      return false;
    }
  }

  async function runNow() {
    setRunning(true);
    setNotice("");
    try {
      const r = await api({ action: "run", force: true });
      setNotice(
        r.disabled
          ? "The birthday automation is off."
          : `Planned ${r.planned.created} new and refreshed ${r.planned.refreshed}. Emails: ${r.email.sent} sent, ${r.email.skipped} skipped, ${r.email.failed} failed.${r.sms.sent + r.sms.failed ? ` Texts: ${r.sms.sent} sent, ${r.sms.failed} failed.` : ""}${r.errors?.length ? ` Problems: ${r.errors.join("; ")}` : ""}`,
      );
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Run failed.");
    } finally {
      setRunning(false);
    }
  }

  const events = useMemo(() => {
    const all = data?.events ?? [];
    return filter === "gifts" ? all.filter((e) => e.gift_status !== "none") : all;
  }, [data, filter]);

  if (!data) {
    return error ? <p className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</p> : <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />;
  }
  const { settings, today } = data;
  const next30 = data.events.filter((e) => e.birthday_on >= today && daysBetween(today, e.birthday_on) <= 30).length;
  const giftsToMail = data.events.filter((e) => e.gift_status === "planned" && e.birthday_on >= today).length;
  const templateName = (id: string | null) => data.templates.find((t) => t.id === (id ?? data.defaultTemplateId))?.name ?? "No template";

  return (
    <div className="space-y-5">
      {/* Settings strip */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border bg-card p-4">
        <label className="flex items-center gap-2.5 text-sm font-medium">
          <Switch checked={settings.enabled} onCheckedChange={(v) => void act({ action: "save_settings", settings: { enabled: v } }, v ? "Birthday automation is on." : "Birthday automation is off.")} />
          Automation {settings.enabled ? "on" : "off"}
        </label>
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">Send at</span>
          <FieldSelect
            value={String(settings.send_hour)}
            onChange={(v) => void act({ action: "save_settings", settings: { send_hour: Number(v) } }, "Send time saved.")}
            options={HOURS}
            className="h-9 w-[110px]"
          />
          <span className="text-muted-foreground">Arizona</span>
        </div>
        <div className="flex gap-4 text-sm">
          <span><strong>{next30}</strong> <span className="text-muted-foreground">birthdays in 30 days</span></span>
          <span className={cn(giftsToMail && "text-amber-700 dark:text-amber-300")}><strong>{giftsToMail}</strong> <span className="text-muted-foreground">gifts to order</span></span>
        </div>
        <Button size="sm" variant="outline" className="ml-auto h-9" onClick={() => void runNow()} disabled={running}>
          {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />} Run now
        </Button>
      </div>

      {error ? (
        <p className="flex items-start justify-between gap-3 rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          {error}
          <button type="button" onClick={() => setError("")} aria-label="Dismiss"><X className="h-4 w-4" /></button>
        </p>
      ) : null}
      {notice ? (
        <p className="flex items-start justify-between gap-3 rounded-md bg-emerald-500/10 p-3 text-sm text-emerald-800 dark:text-emerald-300">
          {notice}
          <button type="button" onClick={() => setNotice("")} aria-label="Dismiss"><X className="h-4 w-4" /></button>
        </p>
      ) : null}

      <Tabs defaultValue="upcoming">
        <TabsList>
          <TabsTrigger value="upcoming">Upcoming</TabsTrigger>
          <TabsTrigger value="rules">Rules ({data.rules.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="upcoming" className="mt-4 space-y-3">
          <div className="flex items-center gap-2">
            {(["all", "gifts"] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={cn("rounded-full border px-3 py-1 text-xs font-medium", filter === f ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted")}
              >
                {f === "all" ? "All birthdays" : "With a gift"}
              </button>
            ))}
            <p className="ml-auto text-xs text-muted-foreground">Planned {settings.horizon_days} days ahead · refreshed hourly</p>
          </div>

          {events.length ? (
            <div className="overflow-x-auto rounded-xl border">
              <table className="w-full min-w-[860px] text-sm">
                <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2.5 font-medium">Birthday</th>
                    <th className="px-3 py-2.5 font-medium">Client</th>
                    <th className="px-3 py-2.5 font-medium">Rule</th>
                    <th className="px-3 py-2.5 font-medium">Email</th>
                    <th className="px-3 py-2.5 font-medium">Gift</th>
                    <th className="px-3 py-2.5" />
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {events.map((e) => (
                    <tr key={e.id} className={cn(e.birthday_on < today && "opacity-60")}>
                      <td className="px-3 py-2.5">
                        <p className="font-medium">{prettyBirthday(e.birthday_on)}</p>
                        <p className="text-xs text-muted-foreground">{when(e.birthday_on, today)}{e.age_turning ? ` · turns ${e.age_turning}` : ""}</p>
                      </td>
                      <td className="px-3 py-2.5">
                        <p className="font-medium">{e.contact?.name ?? "—"}</p>
                        <p className="text-xs text-muted-foreground">{[e.contact?.category, e.contact?.marital_status].filter(Boolean).join(" · ") || "—"}</p>
                      </td>
                      <td className="px-3 py-2.5 text-xs text-muted-foreground">
                        {e.rule_name ?? "—"}
                        {e.overridden ? <Chip className="ml-1.5 bg-muted text-muted-foreground">edited</Chip> : null}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Chip className={tone(e.email_status)}><Mail className="h-3 w-3" /> {STATUS_LABEL[e.email_status]}</Chip>
                          {e.sms_status !== "off" ? <Chip className={tone(e.sms_status)}><MessageSquare className="h-3 w-3" /> {STATUS_LABEL[e.sms_status]}</Chip> : null}
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground" title={e.email_error ?? undefined}>
                          {e.email_status === "sent" && e.email_sent_at ? `sent ${short(e.email_sent_at.slice(0, 10))}` : e.email_status === "pending" ? `goes out ${short(e.email_scheduled_for)}` : e.email_error ? e.email_error.slice(0, 48) : ""}
                        </p>
                      </td>
                      <td className="px-3 py-2.5">
                        {e.gift_status === "none" ? (
                          <span className="text-xs text-muted-foreground">—</span>
                        ) : (
                          <>
                            <Chip className={tone(e.gift_status)}><Gift className="h-3 w-3" /> {GIFT_LABEL[e.gift_status]}</Chip>
                            <p className="mt-1 text-xs text-muted-foreground">
                              {e.gift_type}
                              {e.gift_status === "mailed" || e.gift_status === "delivered" ? ` · mailed ${short(e.gift_mailed_on)}` : e.gift_mail_by ? ` · mail by ${short(e.gift_mail_by)}` : ""}
                            </p>
                          </>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <Button size="sm" variant="ghost" className="h-8" onClick={() => setEditEvent(e)}>
                          <Pencil className="h-3.5 w-3.5" /> Edit
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="flex flex-col items-center rounded-xl border border-dashed py-12 text-center">
              <Cake className="h-8 w-8 text-gold" />
              <p className="mt-3 font-medium">No birthdays in the next {settings.horizon_days} days</p>
              <p className="mt-1 max-w-md text-sm text-muted-foreground">
                Birthdays come from each contact&apos;s date of birth (synced from Redtail). Click Run now after a sync to plan them.
              </p>
            </div>
          )}
        </TabsContent>

        <TabsContent value="rules" className="mt-4 space-y-3">
          <p className="text-sm text-muted-foreground">
            Each client gets the first matching rule, lowest priority number first. Empty filters match everyone. The default template is{" "}
            <strong>{templateName(null)}</strong> (Emails → Automations → Client birthday); edit its content in Emails → Templates.
          </p>
          {data.rules.map((r) => (
            <div key={r.id} className={cn("flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4", !r.enabled && "opacity-60")}>
              <Switch checked={r.enabled} onCheckedChange={(v) => void act({ action: "save_rule", rule: { id: r.id, enabled: v } })} aria-label={`${r.name} on/off`} />
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {r.name} <span className="ml-1 text-xs font-normal text-muted-foreground">priority {r.priority}</span>
                </p>
                <p className="text-sm text-muted-foreground">{describeRule(r)}</p>
                {r.send_email && r.email_template_id ? <p className="text-xs text-muted-foreground">Template: {templateName(r.email_template_id)}</p> : null}
              </div>
              <Button size="sm" variant="ghost" onClick={() => setEditRule(r)}><Pencil className="h-3.5 w-3.5" /> Edit</Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => window.confirm(`Delete the rule "${r.name}"?`) && void act({ action: "delete_rule", id: r.id }, "Rule deleted.")}
                aria-label={`Delete ${r.name}`}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          ))}
          <Button
            variant="outline"
            onClick={() => setEditRule({ name: "", enabled: true, priority: 100, match_categories: [], match_statuses: [], match_marital_statuses: [], match_tags: [], send_email: true, email_template_id: null, email_days_before: 1, send_sms: false, sms_body: "", sms_days_before: 0, gift_type: "", gift_days_before: 14, notes: "" })}
          >
            <Plus className="h-4 w-4" /> Add rule
          </Button>
        </TabsContent>
      </Tabs>

      {editRule ? (
        <RuleDialog
          rule={editRule}
          options={data.options}
          templates={data.templates}
          onClose={() => setEditRule(null)}
          onSave={async (rule) => (await act({ action: "save_rule", rule }, "Rule saved. Upcoming birthdays update on the next run.")) && setEditRule(null)}
        />
      ) : null}
      {editEvent ? (
        <EventDialog
          event={editEvent}
          templates={data.templates}
          onClose={() => setEditEvent(null)}
          onSave={async (patch) => (await act({ action: "update_event", id: editEvent.id, patch }, "Birthday updated.")) && setEditEvent(null)}
        />
      ) : null}
    </div>
  );
}

// ── Rule editor ────────────────────────────────────────────────────────────

function Field({ label, hint, children, className }: { label: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <p className="text-sm font-medium">{label}</p>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

/** Toggle chips from known values, plus a box to add one that isn't listed yet. */
function ChipPicker({ value, options, onChange, placeholder }: { value: string[]; options: string[]; onChange: (v: string[]) => void; placeholder: string }) {
  const [custom, setCustom] = useState("");
  const all = [...new Set([...options, ...value])];
  const toggle = (o: string) => onChange(value.includes(o) ? value.filter((x) => x !== o) : [...value, o]);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {all.length ? (
          all.map((o) => (
            <button
              key={o}
              type="button"
              aria-pressed={value.includes(o)}
              onClick={() => toggle(o)}
              className={cn("rounded-full border px-2.5 py-1 text-xs", value.includes(o) ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted")}
            >
              {o}
            </button>
          ))
        ) : (
          <span className="text-xs text-muted-foreground">None synced yet.</span>
        )}
      </div>
      <Input
        value={custom}
        onChange={(e) => setCustom(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && custom.trim()) {
            e.preventDefault();
            if (!value.includes(custom.trim())) onChange([...value, custom.trim()]);
            setCustom("");
          }
        }}
        placeholder={placeholder}
        className="h-9"
      />
    </div>
  );
}

function RuleDialog({
  rule, options, templates, onClose, onSave,
}: {
  rule: Partial<BirthdayRule>;
  options: Overview["options"];
  templates: Overview["templates"];
  onClose: () => void;
  onSave: (rule: Partial<BirthdayRule>) => Promise<unknown>;
}) {
  const [r, setR] = useState<Partial<BirthdayRule>>(rule);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof BirthdayRule>(k: K, v: BirthdayRule[K]) => setR((x) => ({ ...x, [k]: v }));
  const num = (v: string) => Math.max(0, Math.round(Number(v) || 0));

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{rule.id ? "Edit birthday rule" : "New birthday rule"}</DialogTitle>
          <DialogDescription>Who it applies to, and what they get. The first matching rule (lowest priority) wins.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-[1fr_120px]">
          <Field label="Name"><Input value={r.name ?? ""} onChange={(e) => set("name", e.target.value)} placeholder="AAA clients: gift + email" className="h-9" /></Field>
          <Field label="Priority"><Input type="number" value={r.priority ?? 100} onChange={(e) => set("priority", Math.round(Number(e.target.value) || 0))} className="h-9" /></Field>
        </div>

        <div className="space-y-4 rounded-lg border p-4">
          <p className="text-sm font-semibold">Applies to <span className="font-normal text-muted-foreground">(leave a filter empty to match everyone)</span></p>
          <Field label="Redtail category"><ChipPicker value={r.match_categories ?? []} options={options.categories} onChange={(v) => set("match_categories", v)} placeholder="Add a category, e.g. AAA Client, then Enter" /></Field>
          <Field label="Redtail status"><ChipPicker value={r.match_statuses ?? []} options={options.statuses} onChange={(v) => set("match_statuses", v)} placeholder="Add a status, then Enter" /></Field>
          <Field label="Marital status"><ChipPicker value={r.match_marital_statuses ?? []} options={options.maritalStatuses} onChange={(v) => set("match_marital_statuses", v)} placeholder="Add a marital status, then Enter" /></Field>
          <Field label="SIG tags (any of)"><ChipPicker value={r.match_tags ?? []} options={options.tags} onChange={(v) => set("match_tags", v)} placeholder="Add a tag, then Enter" /></Field>
        </div>

        <div className="space-y-4 rounded-lg border p-4">
          <label className="flex items-center gap-2.5 text-sm font-semibold"><Switch checked={Boolean(r.send_email)} onCheckedChange={(v) => set("send_email", v)} /> Birthday email</label>
          {r.send_email ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Template">
                <FieldSelect value={r.email_template_id ?? ""} onChange={(v) => set("email_template_id", v || null)} options={[{ value: "", label: "Default (Client birthday)" }, ...templates.map((t) => ({ value: t.id, label: `${t.name}${t.status === "draft" ? " (draft)" : ""}` }))]} className="h-9" />
              </Field>
              <Field label="Days before the birthday" hint="0 = on the day"><Input type="number" min={0} max={60} value={r.email_days_before ?? 1} onChange={(e) => set("email_days_before", num(e.target.value))} className="h-9" /></Field>
            </div>
          ) : null}
        </div>

        <div className="space-y-4 rounded-lg border p-4">
          <label className="flex items-center gap-2.5 text-sm font-semibold"><Switch checked={Boolean(r.send_sms)} onCheckedChange={(v) => set("send_sms", v)} /> Birthday text</label>
          {r.send_sms ? (
            <div className="grid gap-4 sm:grid-cols-[1fr_160px]">
              <Field label="Message" hint="{{preferred_name}}, {{advisor_name}}, {{birthday}}">
                <Textarea rows={3} value={r.sms_body ?? ""} onChange={(e) => set("sms_body", e.target.value)} placeholder="Happy birthday, {{preferred_name}}! Wishing you a wonderful year. — {{advisor_name}}, Strategic Income Group" />
              </Field>
              <Field label="Days before"><Input type="number" min={0} max={60} value={r.sms_days_before ?? 0} onChange={(e) => set("sms_days_before", num(e.target.value))} className="h-9" /></Field>
            </div>
          ) : null}
        </div>

        <div className="space-y-4 rounded-lg border p-4">
          <p className="text-sm font-semibold">Mailed gift</p>
          <div className="grid gap-4 sm:grid-cols-[1fr_160px]">
            <Field label="Gift type" hint="Leave empty for no gift"><Input value={r.gift_type ?? ""} onChange={(e) => set("gift_type", e.target.value)} placeholder="e.g. Gift basket" className="h-9" /></Field>
            <Field label="Mail by (days before)"><Input type="number" min={0} max={120} value={r.gift_days_before ?? 14} onChange={(e) => set("gift_days_before", num(e.target.value))} className="h-9" /></Field>
          </div>
        </div>

        <Field label="Notes"><Textarea rows={2} value={r.notes ?? ""} onChange={(e) => set("notes", e.target.value)} /></Field>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button
            disabled={busy || !r.name?.trim()}
            onClick={async () => {
              setBusy(true);
              await onSave(r);
              setBusy(false);
            }}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Save rule
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── One client's birthday ─────────────────────────────────────────────────

function EventDialog({ event, templates, onClose, onSave }: { event: EventRow; templates: Overview["templates"]; onClose: () => void; onSave: (patch: Record<string, unknown>) => Promise<unknown> }) {
  const [p, setP] = useState<Record<string, unknown>>({});
  const [busy, setBusy] = useState(false);
  const v = <K extends keyof BirthdayEvent>(k: K) => (k in p ? p[k] : event[k]) as BirthdayEvent[K];
  const set = (k: keyof BirthdayEvent, val: unknown) => setP((x) => ({ ...x, [k]: val }));
  const sendOptions = (current: SendStatus) => [
    ...(current === "sent" || current === "failed" ? [{ value: current, label: STATUS_LABEL[current], disabled: true }] : []),
    { value: "pending", label: current === "sent" ? "Send again" : current === "failed" ? "Retry" : "Scheduled" },
    { value: "skipped", label: "Skip this year" },
    { value: "off", label: "Off" },
  ];

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{event.contact?.name ?? "Client"} · {prettyBirthday(event.birthday_on)}</DialogTitle>
          <DialogDescription>Changes here apply to this client this year only, and the rules stop updating this birthday.</DialogDescription>
        </DialogHeader>

        <div className="space-y-3 rounded-lg border p-4">
          <p className="flex items-center gap-2 text-sm font-semibold"><Mail className="h-4 w-4" /> Email</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Status"><FieldSelect value={String(v("email_status"))} onChange={(x) => set("email_status", x)} options={sendOptions(event.email_status)} className="h-9" /></Field>
            <Field label="Goes out"><DatePicker value={(v("email_scheduled_for") as string) ?? ""} onChange={(x) => set("email_scheduled_for", x)} /></Field>
            <Field label="Template" className="sm:col-span-2">
              <FieldSelect value={(v("email_template_id") as string) ?? ""} onChange={(x) => set("email_template_id", x || null)} options={[{ value: "", label: "From the rule / default" }, ...templates.map((t) => ({ value: t.id, label: t.name }))]} className="h-9" />
            </Field>
          </div>
          {event.email_error ? <p className="text-xs text-destructive">{event.email_error}</p> : null}
        </div>

        <div className="space-y-3 rounded-lg border p-4">
          <p className="flex items-center gap-2 text-sm font-semibold"><MessageSquare className="h-4 w-4" /> Text</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Status"><FieldSelect value={String(v("sms_status"))} onChange={(x) => set("sms_status", x)} options={sendOptions(event.sms_status)} className="h-9" /></Field>
            <Field label="Goes out"><DatePicker value={(v("sms_scheduled_for") as string) ?? ""} onChange={(x) => set("sms_scheduled_for", x)} /></Field>
            <Field label="Message" className="sm:col-span-2"><Textarea rows={2} value={(v("sms_body") as string) ?? ""} onChange={(e) => set("sms_body", e.target.value)} /></Field>
          </div>
          {event.sms_error ? <p className="text-xs text-destructive">{event.sms_error}</p> : null}
        </div>

        <div className="space-y-3 rounded-lg border p-4">
          <p className="flex items-center gap-2 text-sm font-semibold"><Gift className="h-4 w-4" /> Mailed gift</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Gift type"><Input value={(v("gift_type") as string) ?? ""} onChange={(e) => set("gift_type", e.target.value)} placeholder="e.g. Gift basket" className="h-9" /></Field>
            <Field label="Status"><FieldSelect value={String(v("gift_status"))} onChange={(x) => set("gift_status", x)} options={GIFT_OPTIONS} className="h-9" /></Field>
            <Field label="Mail by"><DatePicker value={(v("gift_mail_by") as string) ?? ""} onChange={(x) => set("gift_mail_by", x)} /></Field>
            <Field label="Mailed on"><DatePicker value={(v("gift_mailed_on") as string) ?? ""} onChange={(x) => set("gift_mailed_on", x)} /></Field>
            <Field label="Tracking" className="sm:col-span-2"><Input value={(v("gift_tracking") as string) ?? ""} onChange={(e) => set("gift_tracking", e.target.value)} placeholder="Carrier tracking number or link" className="h-9" /></Field>
          </div>
        </div>

        <Field label="Notes"><Textarea rows={2} value={(v("notes") as string) ?? ""} onChange={(e) => set("notes", e.target.value)} /></Field>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button
            disabled={busy || !Object.keys(p).length}
            onClick={async () => {
              setBusy(true);
              await onSave(p);
              setBusy(false);
            }}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
