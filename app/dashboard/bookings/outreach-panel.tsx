"use client";

import * as React from "react";
import {
  AlertTriangle, CalendarCheck2, CalendarClock, CheckCircle2, FileText, History, Loader2, Mail, MessageSquare, RotateCcw,
  Send, StopCircle, UserRoundCheck, Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FieldSelect } from "@/components/ui/field-select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DataView, type DataColumn } from "@/components/dashboard/collection";
import { cn } from "@/lib/utils";
import {
  MERGE_FIELDS, OUTREACH_GAP_DAYS, STATUS_LABEL, fillTemplate, monthLabel,
  type OutreachClient, type OutreachMessage, type OutreachOverview, type OutreachTemplate, type OutreachTimeframe,
} from "@/lib/booking/outreach-shared";

// Bookings → Outreach. A planner ticks the clients they need to meet, picks "next 30 days" or a
// month, and sends. The app emails and texts a link to their booking page, follows up on day 7
// and day 14, stops when the client books, and hands the client back after three tries.

const AZ = "America/Phoenix";
const YEAR_MS = 365 * 86_400_000;
const fmtDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: AZ }) : "—";
const fmtShort = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: AZ }) : "";
const isOpen = (c: OutreachClient) => c.outreach?.status === "active" || c.outreach?.status === "needs_planner";
const notMetInYear = (c: OutreachClient) => !c.nextMeeting && (!c.lastMeeting || Date.parse(c.lastMeeting) < Date.now() - YEAR_MS);

function nextMonths(count = 12) {
  const now = new Date();
  const az = new Date(now.getTime() - 7 * 3_600_000);
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(az.getUTCFullYear(), az.getUTCMonth() + i, 1, 12));
    const value = d.toISOString().slice(0, 7);
    return { value, label: d.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" }) };
  });
}

function OutreachPill({ c }: { c: OutreachClient }) {
  const o = c.outreach;
  if (!o) return <span className="text-xs text-muted-foreground">Not contacted</span>;
  const tone =
    o.status === "needs_planner" ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
    : o.status === "booked" ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
    : o.status === "active" ? "border-primary/30 bg-primary/10 text-primary"
    : "border-border bg-muted text-muted-foreground";
  let detail = "";
  if (o.status === "active") {
    detail = o.attempts === 0
      ? `starts ${fmtShort(o.next_attempt_at)}`
      : o.attempts >= 3 ? `3 of 3 sent` : `try ${o.attempts} of 3 · next ${fmtShort(o.next_attempt_at)}`;
  } else if (o.status === "booked") detail = fmtShort(o.booked_at);
  else if (o.status === "needs_planner") detail = "3 tries, no booking";
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span className={cn("inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium", tone)}>{STATUS_LABEL[o.status]}</span>
      {detail && <span className="text-xs text-muted-foreground">{detail}</span>}
    </span>
  );
}

function Reach({ c }: { c: OutreachClient }) {
  return (
    <span className="inline-flex items-center gap-2 text-muted-foreground">
      <Mail className={cn("h-3.5 w-3.5", c.canEmail ? "text-foreground" : "opacity-30")} aria-label={c.canEmail ? "Can email" : "No email or email opt-in"} />
      <MessageSquare className={cn("h-3.5 w-3.5", c.canText ? "text-foreground" : "opacity-30")} aria-label={c.canText ? "Can text" : "No textable phone or SMS opt-in"} />
    </span>
  );
}

export function OutreachPanel({ token }: { token: string }) {
  const [data, setData] = React.useState<OutreachOverview | null>(null);
  const [planner, setPlanner] = React.useState<string>("");
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [sendFor, setSendFor] = React.useState<OutreachClient[] | null>(null);
  const [historyFor, setHistoryFor] = React.useState<OutreachClient | null>(null);
  const [templatesOpen, setTemplatesOpen] = React.useState(false);

  const load = React.useCallback(async (plannerId?: string) => {
    setLoading(true); setError(null);
    try {
      const qs = plannerId ? `?planner=${encodeURIComponent(plannerId)}` : "";
      const res = await fetch(`/api/booking/outreach${qs}`, { headers: { "x-sig-action-token": token }, cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Couldn't load outreach.");
      setData(json as OutreachOverview);
      setPlanner((json as OutreachOverview).plannerId ?? "");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load outreach.");
    } finally {
      setLoading(false);
    }
  }, [token]);
  React.useEffect(() => { void load(); }, [load]);

  async function post(body: Record<string, unknown>) {
    const res = await fetch("/api/booking/outreach", {
      method: "POST", headers: { "content-type": "application/json", "x-sig-action-token": token }, body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || "Request failed.");
    return json;
  }

  async function decide(rows: OutreachClient[], decision: "restart" | "stop" | "booked") {
    const todo = rows.filter((r) => r.outreach && (decision === "restart" ? r.outreach.status !== "active" : isOpen(r)));
    if (!todo.length) return "Nothing to change for these clients.";
    if (decision === "stop" && !window.confirm(`Stop outreach for ${todo.length === 1 ? todo[0].name : `${todo.length} clients`}? No more emails or texts will go out.`)) return false;
    try {
      for (const r of todo) await post({ action: "decide", id: r.outreach!.id, decision });
      await load(planner);
      return decision === "restart" ? `Three more tries started for ${todo.length === 1 ? todo[0].name : `${todo.length} clients`}.` : decision === "stop" ? "Outreach stopped." : "Marked as booked.";
    } catch (e) {
      setError(e instanceof Error ? e.message : "Update failed.");
      return false;
    }
  }

  if (loading && !data) {
    return <div className="flex items-center gap-2 rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading your clients…</div>;
  }
  if (!data) {
    return <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">{error ?? "Couldn't load outreach."} <button className="ml-2 underline" onClick={() => void load()}>Try again</button></div>;
  }

  const clients = data.clients;
  const plannerInfo = data.planners.find((p) => p.id === planner) ?? null;
  const columns: DataColumn<OutreachClient>[] = [
    { id: "last", label: "Last meeting", cell: (c) => fmtDate(c.lastMeeting), sort: (c) => c.lastMeeting ?? "", exportValue: (c) => c.lastMeeting ?? "" },
    { id: "next", label: "Next meeting", cell: (c) => fmtDate(c.nextMeeting), sort: (c) => c.nextMeeting ?? "", exportValue: (c) => c.nextMeeting ?? "" },
    { id: "outreach", label: "Outreach", cell: (c) => <OutreachPill c={c} />, sort: (c) => c.outreach?.status ?? "", exportValue: (c) => (c.outreach ? STATUS_LABEL[c.outreach.status] : "") },
    { id: "reach", label: "Reach", cell: (c) => <Reach c={c} />, exportValue: (c) => [c.canEmail ? "email" : "", c.canText ? "text" : ""].filter(Boolean).join(" ") },
    { id: "csa", label: "CSA", cell: (c) => c.csaName ?? "—", sort: (c) => c.csaName ?? "", defaultHidden: true },
    ...(data.canChoosePlanner ? [{ id: "planner", label: "Planner", cell: (c: OutreachClient) => c.plannerName ?? <span className="text-muted-foreground">Unassigned</span>, sort: (c: OutreachClient) => c.plannerName ?? "" }] : []),
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-border bg-card p-3">
        <div className="min-w-0 space-y-1">
          <p className="text-sm font-semibold">Booking requests and follow-ups</p>
          <p className="max-w-2xl text-xs text-muted-foreground">
            Tick the clients you need to meet and choose when. Each gets an email and text with your booking link and a short how-to video,
            a follow-up email after {OUTREACH_GAP_DAYS} days, then an email and text {OUTREACH_GAP_DAYS} days later. It stops as soon as they book.
            After three tries the client comes back to you. Messages go out 8am–8pm Arizona time, Monday to Friday.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {data.canChoosePlanner && data.planners.length > 0 && (
            <div className="w-56">
              <FieldSelect aria-label="Planner" value={planner} onChange={(v) => { setPlanner(v); void load(v); }} options={data.planners.map((p) => ({ value: p.id, label: p.name }))} className="h-9" />
            </div>
          )}
          <Button variant="outline" size="sm" onClick={() => setTemplatesOpen(true)}><FileText className="h-4 w-4" /> Wording</Button>
        </div>
      </div>

      {data.setupNeeded && <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-200"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{data.setupNeeded}</div>}
      {!data.planners.length && !data.setupNeeded && (
        <div className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
          {data.canChoosePlanner ? "No planner has an active booking page yet. Add one under Booking Pages first." : "You need an active booking page to send booking requests. Ask a SIG Admin to set one up for you."}
        </div>
      )}
      {error && <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</div>}
      {notice && <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-800 dark:text-emerald-200"><span>{notice}</span><button className="text-xs underline" onClick={() => setNotice(null)}>Dismiss</button></div>}

      {plannerInfo && (
        <DataView<OutreachClient>
          storageKey="bookings-outreach"
          exportName="sig-booking-outreach"
          noun={["client", "clients"]}
          defaultView="table"
          views={["table", "list", "cards"]}
          loading={loading}
          items={clients}
          getId={(c) => c.id}
          title={(c) => c.name}
          subtitle={(c) => [c.email, c.phone].filter(Boolean).join(" · ") || "No email or phone"}
          badge={(c) => (c.outreach ? <OutreachPill c={c} /> : null)}
          meta={(c) => `Last met ${fmtDate(c.lastMeeting)}`}
          columns={columns}
          searchText={(c) => [c.name, c.email, c.phone, c.csaName, c.plannerName].join(" ")}
          stats={[
            { label: "To meet", value: clients.filter((c) => notMetInYear(c) && !isOpen(c)).length, icon: Users, hint: "No meeting in 12 months, none booked" },
            { label: "Reaching out", value: clients.filter((c) => c.outreach?.status === "active").length, icon: Send },
            { label: "Needs you", value: clients.filter((c) => c.outreach?.status === "needs_planner").length, icon: AlertTriangle, hint: "3 tries, no booking" },
            { label: "Booked", value: clients.filter((c) => c.outreach?.status === "booked").length, icon: CalendarCheck2, hint: "From outreach" },
          ]}
          filters={[
            { id: "to_meet", label: "To meet", test: (c) => notMetInYear(c) && !isOpen(c) },
            { id: "needs", label: "Needs you", test: (c) => c.outreach?.status === "needs_planner" },
            { id: "active", label: "Reaching out", test: (c) => c.outreach?.status === "active" },
            { id: "booked", label: "Booked", test: (c) => c.outreach?.status === "booked" },
            { id: "all", label: "All my clients", test: () => true },
          ]}
          actions={[
            { label: "Send booking request", icon: Send, show: (sel) => sel.some((c) => !isOpen(c)), run: (sel) => { setSendFor(sel.filter((c) => !isOpen(c))); } },
            { label: "Try 3 more times", icon: RotateCcw, show: (sel) => sel.some((c) => c.outreach && c.outreach.status !== "active"), run: (sel) => decide(sel, "restart") },
            { label: "Mark booked", icon: UserRoundCheck, show: (sel) => sel.some(isOpen), run: (sel) => decide(sel, "booked") },
            { label: "History", icon: History, single: true, show: (sel) => Boolean(sel[0]?.outreach), run: (sel) => setHistoryFor(sel[0]) },
            { label: "Stop", icon: StopCircle, destructive: true, show: (sel) => sel.some(isOpen), run: (sel) => decide(sel, "stop") },
          ]}
          empty={
            data.canChoosePlanner
              ? `No clients for ${plannerInfo.name} yet. Clients appear here once they're assigned a planner (Client Portal → team, or the Redtail Writing Advisor).`
              : "No clients are assigned to you yet. A SIG Admin can assign them in the Client Portal, or they come across from Redtail."
          }
        />
      )}

      {sendFor && plannerInfo && (
        <SendDialog
          clients={sendFor} planner={plannerInfo} templates={data.templates} videoUrl={data.videoUrl}
          onClose={() => setSendFor(null)}
          onSend={async (input) => {
            const r = await post({ action: "start", plannerId: plannerInfo.id, contactIds: sendFor.map((c) => c.id), ...input });
            setSendFor(null);
            const skipped = (r.skipped ?? []) as { name: string; reason: string }[];
            const sent = r.run?.sent ? `${r.run.sent.email} email${r.run.sent.email === 1 ? "" : "s"} and ${r.run.sent.sms} text${r.run.sent.sms === 1 ? "" : "s"} sent now` : "";
            setNotice([
              `Outreach started for ${r.created} client${r.created === 1 ? "" : "s"}.`,
              sent && `${sent}.`,
              r.created && r.run && r.run.sent.email + r.run.sent.sms === 0 ? "The first messages go out at the next send time." : "",
              skipped.length ? `Skipped ${skipped.map((s) => `${s.name} (${s.reason.replace(/\.$/, "")})`).join(", ")}.` : "",
            ].filter(Boolean).join(" "));
            await load(plannerInfo.id);
          }}
        />
      )}
      {historyFor && <HistoryDialog client={historyFor} token={token} onClose={() => setHistoryFor(null)} />}
      {templatesOpen && (
        <TemplatesDialog
          templates={data.templates} canEdit={data.canEditTemplates}
          onClose={() => setTemplatesOpen(false)}
          onSave={async (t, reset) => {
            const r = await post({ action: "save_template", ...t, reset });
            setData((d) => (d ? { ...d, templates: r.templates } : d));
          }}
        />
      )}
    </div>
  );
}

// ── Send ───────────────────────────────────────────────────────────────────────

function SendDialog({ clients, planner, templates, videoUrl, onClose, onSend }: {
  clients: OutreachClient[];
  planner: OutreachOverview["planners"][number];
  templates: OutreachTemplate[];
  videoUrl: string | null;
  onClose: () => void;
  onSend: (input: { timeframe: OutreachTimeframe; month: string | null; bookingTypeId: string }) => Promise<void>;
}) {
  const months = React.useMemo(() => nextMonths(12), []);
  const [timeframe, setTimeframe] = React.useState<OutreachTimeframe>("soon");
  const [month, setMonth] = React.useState(months[1]?.value ?? months[0].value);
  const [page, setPage] = React.useState(planner.pages[0]?.id ?? "");
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);

  const pageInfo = planner.pages.find((p) => p.id === page) ?? planner.pages[0];
  const unreachable = clients.filter((c) => !c.canEmail && !c.canText);
  const both = clients.filter((c) => c.canEmail && c.canText).length;
  const emailOnly = clients.filter((c) => c.canEmail && !c.canText).length;
  const textOnly = clients.filter((c) => !c.canEmail && c.canText).length;
  const t1 = templates.find((t) => t.timeframe === timeframe && t.attempt === 1)!;
  const first = clients.find((c) => c.canEmail || c.canText) ?? clients[0];
  const mLabel = monthLabel(`${month}-01`);
  const sample: Record<string, string> = {
    first_name: first?.name.split(/\s+/)[0] ?? "there",
    planner_name: planner.name, planner_first_name: planner.name.split(/\s+/)[0],
    month: mLabel, timeframe: timeframe === "month" ? `in ${mLabel}` : "in the next few weeks",
    booking_link: `${typeof window !== "undefined" ? window.location.origin : ""}/book/${pageInfo?.slug ?? ""}`,
    video_link: videoUrl ?? "", office_phone: "(480) 466-7070",
  };
  // A later month goes out once that month opens on the booking page.
  const opens = React.useMemo(() => {
    if (timeframe !== "month" || !pageInfo) return null;
    const start = Date.parse(`${month}-01T08:00:00-07:00`) - Math.max(1, pageInfo.maxAdvanceDays - 1) * 86_400_000;
    return start > Date.now() ? new Date(start).toISOString() : null;
  }, [timeframe, month, pageInfo]);

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Send booking request{clients.length === 1 ? ` to ${clients[0].name}` : ` to ${clients.length} clients`}</DialogTitle>
          <DialogDescription>From {planner.name}. Replies go to {planner.name.split(/\s+/)[0]}&rsquo;s email.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div role="radiogroup" aria-label="When to meet" className="grid gap-2 sm:grid-cols-2">
            {([["soon", "In the next 30 days", "\"I'd like to set up a time to get together.\""], ["month", "In a specific month", "\"It's not time yet, but could we find a time in March?\""]] as [OutreachTimeframe, string, string][]).map(([v, label, hint]) => (
              <button key={v} type="button" role="radio" aria-checked={timeframe === v} onClick={() => setTimeframe(v)}
                className={cn("rounded-lg border p-3 text-left transition-colors", timeframe === v ? "border-primary bg-primary/5 ring-1 ring-primary" : "border-border hover:bg-muted/50")}>
                <span className="block text-sm font-semibold">{label}</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">{hint}</span>
              </button>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {timeframe === "month" && (
              <label className="space-y-1 text-sm">
                <span className="font-medium">Month</span>
                <FieldSelect aria-label="Month" value={month} onChange={setMonth} options={months} className="h-9" />
              </label>
            )}
            <label className="space-y-1 text-sm">
              <span className="font-medium">Booking page</span>
              <FieldSelect aria-label="Booking page" value={page} onChange={setPage} options={planner.pages.map((p) => ({ value: p.id, label: p.name }))} className="h-9" />
            </label>
          </div>

          <div className="rounded-lg border border-border bg-muted/30 p-3 text-sm">
            <p className="font-medium">What happens</p>
            <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
              <li>{opens ? `First message: ${fmtShort(opens)}, when ${mLabel} opens on this booking page (${pageInfo?.maxAdvanceDays} days ahead).` : "First message: now (or at 8am on the next weekday, if it's after hours)."}</li>
              <li>{both ? `${both} by email and text. ` : ""}{emailOnly ? `${emailOnly} by email only (no SMS opt-in). ` : ""}{textOnly ? `${textOnly} by text only. ` : ""}</li>
              {unreachable.length > 0 && <li className="text-amber-700 dark:text-amber-300">Skipped, no email or textable phone: {unreachable.map((c) => c.name).join(", ")}.</li>}
              <li>Follow-ups on day {OUTREACH_GAP_DAYS} (email) and day {OUTREACH_GAP_DAYS * 2} (email and text). Stops when they book.</li>
            </ul>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium">First message{first ? ` (as ${first.name.split(/\s+/)[0]} will see it)` : ""}</p>
            <div className="rounded-lg border border-border bg-background p-3 text-sm">
              <p className="font-semibold">{fillTemplate(t1.subject, sample)}</p>
              <div className="mt-2 space-y-2 whitespace-pre-line text-muted-foreground">{fillTemplate(t1.email_body, sample)}</div>
              <p className="mt-3 inline-block rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground">Pick a time</p>
              {videoUrl && <p className="mt-2 text-xs text-primary underline">Watch a short video on how to book</p>}
            </div>
            {t1.sms_body && (
              <div className="rounded-lg border border-border bg-background p-3 text-sm text-muted-foreground">
                <span className="mb-1 flex items-center gap-1.5 text-xs font-medium text-foreground"><MessageSquare className="h-3.5 w-3.5" /> Text</span>
                {fillTemplate(t1.sms_body, sample)} Reply STOP to opt out.
              </div>
            )}
          </div>
          {err && <p className="text-sm text-destructive">{err}</p>}
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button
            disabled={busy || !page || unreachable.length === clients.length}
            onClick={async () => {
              setBusy(true); setErr(null);
              try { await onSend({ timeframe, month: timeframe === "month" ? month : null, bookingTypeId: page }); }
              catch (e) { setErr(e instanceof Error ? e.message : "Couldn't send."); setBusy(false); }
            }}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            {opens ? "Schedule" : "Send"} to {clients.length - unreachable.length} client{clients.length - unreachable.length === 1 ? "" : "s"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── History ────────────────────────────────────────────────────────────────────

function HistoryDialog({ client, token, onClose }: { client: OutreachClient; token: string; onClose: () => void }) {
  const [msgs, setMsgs] = React.useState<OutreachMessage[] | null>(null);
  const [err, setErr] = React.useState<string | null>(null);
  React.useEffect(() => {
    fetch(`/api/booking/outreach?history=${client.outreach!.id}`, { headers: { "x-sig-action-token": token }, cache: "no-store" })
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error); setMsgs(j.messages ?? []); })
      .catch((e) => setErr(e instanceof Error ? e.message : "Couldn't load history."));
  }, [client, token]);
  const o = client.outreach!;
  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Outreach to {client.name}</DialogTitle>
          <DialogDescription>
            {o.timeframe === "month" ? `For ${monthLabel(o.target_month)}` : "Next 30 days"} · started {fmtDate(o.created_at)} · {STATUS_LABEL[o.status]}
            {o.outcome_note ? ` · ${o.outcome_note}` : ""}
          </DialogDescription>
        </DialogHeader>
        {err && <p className="text-sm text-destructive">{err}</p>}
        {!msgs && !err && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</p>}
        {msgs && !msgs.length && <p className="text-sm text-muted-foreground">Nothing sent yet.{o.next_attempt_at ? ` The first message goes out ${fmtShort(o.next_attempt_at)}.` : ""}</p>}
        <ol className="space-y-2">
          {msgs?.map((m) => (
            <li key={m.id} className="rounded-lg border border-border p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                {m.channel === "email" ? <Mail className="h-4 w-4" /> : <MessageSquare className="h-4 w-4" />}
                <span className="font-medium">Try {m.attempt} · {m.channel === "email" ? "Email" : "Text"}</span>
                <span className={cn("rounded-full px-2 py-0.5 text-xs", m.status === "sent" ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : m.status === "failed" ? "bg-destructive/10 text-destructive" : "bg-muted text-muted-foreground")}>{m.status}</span>
                <span className="ml-auto text-xs text-muted-foreground">{new Date(m.created_at).toLocaleString("en-US", { timeZone: AZ, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>
              </div>
              {m.subject && <p className="mt-1 text-xs font-medium">{m.subject}</p>}
              {m.channel === "sms" && m.body && <p className="mt-1 text-xs text-muted-foreground">{m.body}</p>}
              {m.error && <p className="mt-1 text-xs text-muted-foreground">{m.error}</p>}
              {m.channel === "sms" && m.status === "sent" && <p className="mt-1 text-[11px] text-muted-foreground">{m.redtail_logged_at ? "Recorded in Redtail." : "Will be recorded in Redtail once Production is connected."}</p>}
            </li>
          ))}
        </ol>
        <DialogFooter><Button variant="outline" onClick={onClose}>Close</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Wording ────────────────────────────────────────────────────────────────────

function TemplatesDialog({ templates, canEdit, onClose, onSave }: {
  templates: OutreachTemplate[]; canEdit: boolean; onClose: () => void;
  onSave: (t: OutreachTemplate, reset: boolean) => Promise<void>;
}) {
  const [key, setKey] = React.useState("soon:1");
  const current = templates.find((t) => `${t.timeframe}:${t.attempt}` === key)!;
  const [draft, setDraft] = React.useState<OutreachTemplate>(current);
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState<string | null>(null);
  React.useEffect(() => { setDraft(current); setMsg(null); }, [current]);
  const dirty = draft.subject !== current.subject || draft.email_body !== current.email_body || draft.sms_body !== current.sms_body;
  const tabs: { k: string; label: string }[] = [
    { k: "soon:1", label: "30 days · Try 1" }, { k: "soon:2", label: "Try 2" }, { k: "soon:3", label: "Try 3" },
    { k: "month:1", label: "Month · Try 1" }, { k: "month:2", label: "Try 2" }, { k: "month:3", label: "Try 3" },
  ];
  async function save(reset: boolean) {
    setBusy(true); setMsg(null);
    try { await onSave(draft, reset); setMsg(reset ? "Back to the starter wording." : "Saved."); }
    catch (e) { setMsg(e instanceof Error ? e.message : "Couldn't save."); }
    finally { setBusy(false); }
  }
  return (
    <Dialog open onOpenChange={(v) => { if (!v && !busy) onClose(); }}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Outreach wording</DialogTitle>
          <DialogDescription>
            One email (and optional text) per try, for each timeframe. {canEdit ? "Paste in SIG's own templates when Julie or Mo send them." : "Only an Admin can change the wording."} The &ldquo;Pick a time&rdquo; button and video link are added under the email automatically.
          </DialogDescription>
        </DialogHeader>
        <div role="tablist" aria-label="Template" className="flex flex-wrap gap-1 rounded-lg border border-border bg-card p-0.5 text-xs">
          {tabs.map((t) => {
            const tpl = templates.find((x) => `${x.timeframe}:${x.attempt}` === t.k);
            return (
              <button key={t.k} role="tab" aria-selected={key === t.k} onClick={() => setKey(t.k)} className={cn("rounded-md px-2.5 py-1.5 font-medium", key === t.k ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground")}>
                {t.label}{tpl?.saved ? " ✓" : ""}
              </button>
            );
          })}
        </div>
        <div className="space-y-3">
          <label className="block space-y-1 text-sm">
            <span className="font-medium">Email subject</span>
            <Input value={draft.subject} disabled={!canEdit} onChange={(e) => setDraft({ ...draft, subject: e.target.value })} />
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-medium">Email text</span>
            <Textarea rows={9} value={draft.email_body} disabled={!canEdit} onChange={(e) => setDraft({ ...draft, email_body: e.target.value })} />
            <span className="block text-xs text-muted-foreground">A blank line starts a new paragraph.</span>
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-medium">Text message <span className="font-normal text-muted-foreground">(leave empty for email only)</span></span>
            <Textarea rows={3} value={draft.sms_body} disabled={!canEdit} onChange={(e) => setDraft({ ...draft, sms_body: e.target.value })} />
            <span className="block text-xs text-muted-foreground">&ldquo;Reply STOP to opt out.&rdquo; is added if it&rsquo;s missing. {draft.sms_body.length}/480</span>
          </label>
          <div className="rounded-lg border border-border bg-muted/30 p-3">
            <p className="text-xs font-medium">Fill-in fields</p>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {MERGE_FIELDS.map((f) => (
                <span key={f.key} title={f.label} className="rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[11px]">{`{{${f.key}}}`}</span>
              ))}
            </div>
          </div>
          {msg && <p className="flex items-center gap-1.5 text-sm text-muted-foreground"><CheckCircle2 className="h-4 w-4" /> {msg}</p>}
        </div>
        <DialogFooter className="gap-2">
          {canEdit && current.saved && <Button variant="ghost" onClick={() => void save(true)} disabled={busy}><RotateCcw className="h-4 w-4" /> Starter wording</Button>}
          <Button variant="outline" onClick={onClose} disabled={busy}>Close</Button>
          {canEdit && <Button onClick={() => void save(false)} disabled={busy || !dirty}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CalendarClock className="h-4 w-4" />} Save</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
