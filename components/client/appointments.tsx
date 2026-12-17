"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarCheck, CalendarClock, CalendarX2, CheckCircle2, Hourglass, Loader2, MapPin, Phone } from "lucide-react";
import { BookingCalendar, Empty } from "@/components/booking/booking-calendar";
import { fmtDayYear, fmtTime, tzName } from "@/components/booking/format";
import { NotifyPrefs } from "@/components/booking/notify-prefs";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { Slot } from "@/lib/booking/types";
import { APPROVAL } from "@/lib/client/appointment-status";
import type { BookableMeeting, MeetingCard } from "@/lib/client/types";
import { CONTACT } from "@/lib/public-site/site-data";
import { cn } from "@/lib/utils";
import { ApprovalChip } from "./approval-chip";
import { clientPost, Questions, unanswered, type Answers } from "./questions";

const API = "/api/client/appointments";
const when = (m: { start: string; end: string; timezone: string }) => `${fmtTime(m.start, m.timezone)} – ${fmtTime(m.end, m.timezone)} (${tzName(m.timezone)})`;
const STATUS: Record<string, string> = { canceled: "Canceled", completed: "Done", no_show: "Missed" };
type Done = { text: string; pending: boolean };

type Mode = { book: BookableMeeting } | { move: MeetingCard };

export function Appointments({ meetings, options, email, phone, startBooking }: { meetings: MeetingCard[]; options: BookableMeeting[]; email: string | null; phone: string | null; startBooking: boolean }) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode | null>(startBooking && options.length === 1 ? { book: options[0] } : null);
  const [choosing, setChoosing] = useState(startBooking && options.length > 1);
  const [canceling, setCanceling] = useState<MeetingCard | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const top = useRef<HTMLDivElement>(null);
  const upcoming = meetings.filter((m) => m.upcoming).reverse();
  const past = meetings.filter((m) => !m.upcoming);
  const waiting = upcoming.filter((m) => m.status === "pending").length;
  const finish = (text: Done) => {
    setMode(null);
    setChoosing(false);
    setDone(text);
    router.refresh();
    requestAnimationFrame(() => top.current?.focus());
  };
  const begin = () => {
    setDone(null);
    if (options.length === 1) setMode({ book: options[0] });
    else setChoosing(true);
  };

  if (mode) return <PickTime mode={mode} email={email} phone={phone} onBack={() => setMode(null)} onDone={finish} />;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div ref={top} tabIndex={-1} className="outline-none"><h1 className="font-serif text-4xl">Appointments</h1><p className="mt-2 text-lg text-muted-foreground">Your meetings with SIG.</p></div>
        {options.length ? <Button className="h-12 text-base" onClick={begin}><CalendarCheck className="h-5 w-5" /> Book a meeting</Button>
          : <Button asChild className="h-12 text-base"><a href={CONTACT.phoneHref}><Phone className="h-5 w-5" /> Call to book</a></Button>}
      </div>
      {done ? done.pending ? (
        <div role="status" className={cn("flex items-start gap-3 rounded-xl border p-4 text-base", APPROVAL.pending.chip)}>
          <Hourglass className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
          <div><p className="font-semibold">{done.text}</p><p className="mt-1">{APPROVAL.pending.note}</p></div>
        </div>
      ) : <p role="status" className="flex items-center gap-3 rounded-xl border border-brand-sage/40 bg-brand-sage/10 p-4 text-base"><CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden /> {done.text}</p> : null}
      {waiting && !done?.pending ? (
        <p className={cn("flex items-start gap-3 rounded-xl border p-4 text-base", APPROVAL.pending.chip)}>
          <Hourglass className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
          <span>{waiting === 1 ? "1 appointment is" : `${waiting} appointments are`} waiting for your planner&rsquo;s approval. It&rsquo;s not confirmed until it&rsquo;s approved.</span>
        </p>
      ) : null}

      {choosing ? (
        <section className="space-y-3">
          <h2 className="font-serif text-2xl">What would you like to book?</h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{options.map((o) => (
            <button key={o.id} type="button" onClick={() => setMode({ book: o })} className="sig-dash-card p-5 text-left transition hover:border-brand-gold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <span className="block text-lg font-semibold">{o.name}</span>
              <span className="block text-base text-muted-foreground">{o.minutes} minutes with {o.host}</span>
              {o.description ? <span className="mt-2 block text-sm text-muted-foreground">{o.description}</span> : null}
            </button>
          ))}</div>
        </section>
      ) : null}

      <section className="space-y-3">
        <h2 className="font-serif text-2xl">Coming up</h2>
        {upcoming.length ? upcoming.map((m) => (
          <article key={m.id} className="sig-dash-card flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:p-6">
            <DateTile iso={m.start} tz={m.timezone} />
            <div className="min-w-0 flex-1 text-base">
              <ApprovalChip m={m} className="mb-2" />
              <h3 className="text-lg font-semibold">{m.name} with {m.host}</h3>
              <p>{fmtDayYear(m.start, m.timezone)}</p>
              {m.status === "pending" ? <p className="text-sm text-muted-foreground">Not confirmed yet. We&rsquo;re holding this time while {m.host.split(",")[0]} reviews it.</p> : null}
              <p className="text-muted-foreground">{when(m)}</p>
              <p className="flex items-start gap-1.5 text-muted-foreground"><MapPin className="mt-1 h-4 w-4 shrink-0" aria-hidden /> {m.where}</p>
              {m.canChange ? null : <p className="mt-2 text-sm">To change this meeting, call <a className="font-semibold hover:underline" href={CONTACT.phoneHref}>{CONTACT.phone}</a>.</p>}
            </div>
            {m.canChange ? (
              <div className="flex flex-wrap gap-2 sm:flex-col">
                <Button variant="outline" className="h-11 text-base" onClick={() => { setDone(null); setMode({ move: m }); }}><CalendarClock className="h-5 w-5" /> Change time</Button>
                <Button variant="ghost" className="h-11 text-base" onClick={() => setCanceling(m)}><CalendarX2 className="h-5 w-5" /> Cancel</Button>
              </div>
            ) : null}
          </article>
        )) : <p className="sig-dash-card p-6 text-lg text-muted-foreground">No meetings booked yet.</p>}
      </section>

      {past.length ? (
        <section className="space-y-3">
          <h2 className="font-serif text-2xl">Past and canceled</h2>
          <ul className="sig-dash-card divide-y">{past.map((m) => (
            <li key={m.id} className="flex items-center justify-between gap-4 px-5 py-4 text-base">
              <span><span className="block font-medium">{m.name} with {m.host}</span><span className="text-sm text-muted-foreground">{fmtDayYear(m.start, m.timezone)}</span></span>
              {m.declined ? <ApprovalChip m={m} className="shrink-0" /> : <span className="shrink-0 rounded-full bg-muted px-3 py-1 text-sm text-muted-foreground">{STATUS[m.status] ?? "Past"}</span>}
            </li>
          ))}</ul>
        </section>
      ) : null}
      <CancelDialog key={canceling?.id ?? "none"} m={canceling} onClose={() => setCanceling(null)} onDone={() => { setCanceling(null); finish({ text: "Your meeting is canceled.", pending: false }); }} />
    </div>
  );
}

function DateTile({ iso, tz }: { iso: string; tz: string }) {
  const part = (o: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleDateString("en-US", { timeZone: tz, ...o });
  return (
    <div aria-hidden className="flex h-20 w-20 shrink-0 flex-col items-center justify-center rounded-2xl bg-primary text-primary-foreground">
      <span className="text-xs font-semibold uppercase tracking-wider opacity-80">{part({ month: "short" })}</span>
      <span className="font-serif text-3xl leading-none">{part({ day: "numeric" })}</span>
    </div>
  );
}

function PickTime({ mode, email, phone: phoneOnFile, onBack, onDone }: { mode: Mode; email: string | null; phone: string | null; onBack: () => void; onDone: (d: Done) => void }) {
  const book = "book" in mode ? mode.book : null;
  const move = "move" in mode ? mode.move : null;
  const m = (book ?? move)!;
  const url = `${API}?${book ? "type" : "id"}=${m.id}`;
  const [slots, setSlots] = useState<Slot[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [answers, setAnswers] = useState<Answers>({});
  const [phone, setPhone] = useState(phoneOnFile ?? "");
  const [notifyEmail, setNotifyEmail] = useState(false);
  const [notifySms, setNotifySms] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const load = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) throw new Error();
      setSlots((await res.json()).slots ?? []);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [url]);
  useEffect(() => {
    void load();
    heading.current?.focus();
  }, [load]);

  const noPhone = notifySms && phone.replace(/\D/g, "").length < 10;
  async function save() {
    if (!slot) return;
    setBusy(true);
    setError("");
    try {
      const r = await clientPost<{ status?: string }>(API, book ? { action: "book", typeId: book.id, start: slot.start, answers, phone, notifyEmail, notifySms } : { action: "move", id: m.id, start: slot.start });
      const at = `${fmtDayYear(slot.start, m.timezone)} at ${fmtTime(slot.start, m.timezone)}`;
      const pending = r.status === "pending" || (!book && move?.status === "pending");
      onDone(pending
        ? { text: `${book ? "Request sent" : "New time requested"}: ${at}. Waiting for ${m.host.split(",")[0]} to approve it.`, pending: true }
        : { text: `${book ? "You're booked" : "Your meeting moved"}: ${at}.`, pending: false });
    } catch (e) {
      setError((e as Error).message);
      if ((e as { taken?: boolean }).taken) {
        setSlot(null);
        void load();
      }
      setBusy(false);
    }
  }
  return (
    <div className="space-y-6">
      <div>
        <Button variant="ghost" className="-ml-3 h-11 text-base" onClick={onBack}>← Back</Button>
        <h1 ref={heading} tabIndex={-1} className="mt-2 font-serif text-4xl outline-none">{book ? "Pick a time" : "Pick a new time"}</h1>
        <p className="mt-2 text-lg text-muted-foreground">{m.name} with {m.host}{book ? `, ${book.minutes} minutes` : `. Now: ${fmtDayYear(move!.start, m.timezone)} at ${fmtTime(move!.start, m.timezone)}`}</p>
      </div>
      {error ? <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-base text-destructive">{error}</p> : null}
      <BookingCalendar
        idPrefix="client" slots={slots} loading={loading} error={failed} onRetry={() => void load()} timezone={m.timezone} maxAdvanceDays={m.maxAdvanceDays} selected={slot} onSelect={setSlot}
        empty={<Empty icon={CalendarClock} title="No open times" body="Call us and we'll find you a time."><Button asChild className="h-11"><a href={CONTACT.phoneHref}><Phone className="h-4 w-4" /> {CONTACT.phone}</a></Button></Empty>}
      />
      {slot ? (
        <section className="sig-dash-card space-y-5 p-5 sm:p-6">
          <p className="text-lg"><strong>{fmtDayYear(slot.start, m.timezone)}</strong><br />{fmtTime(slot.start, m.timezone)} ({tzName(m.timezone)}) · {m.where}</p>
          {book ? (
            <>
              <Questions questions={book.questions} answers={answers} onChange={setAnswers} prefix="meet" />
              <div className="space-y-2"><Label htmlFor="meet-phone" className="text-base">Best phone for this meeting</Label><Input id="meet-phone" type="tel" autoComplete="tel" className="h-12 text-base" value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
              <NotifyPrefs idPrefix="meet" notifyEmail={notifyEmail} notifySms={notifySms} onEmail={setNotifyEmail} onSms={setNotifySms} missingPhone={noPhone} />
              {notifyEmail && email ? <p className="text-sm text-muted-foreground">Emails go to {email}.</p> : null}
            </>
          ) : null}
          {book?.needsApproval ? (
            <p className={cn("flex items-start gap-3 rounded-xl border p-4 text-base", APPROVAL.pending.chip)}>
              <Hourglass className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
              <span><strong>Your planner approves every appointment.</strong> This sends a request to {book.host.split(",")[0]}. It isn&rsquo;t confirmed until it&rsquo;s approved, and we&rsquo;ll let you know as soon as it is.</span>
            </p>
          ) : null}
          <Button className="h-12 w-full text-base sm:w-auto" disabled={busy || noPhone || Boolean(book && unanswered(book.questions, answers))} onClick={save}>{busy ? <Loader2 className="h-5 w-5 animate-spin" /> : null} {book ? (book.needsApproval ? "Request this time" : "Book this time") : "Move my meeting"}</Button>
        </section>
      ) : null}
    </div>
  );
}

function CancelDialog({ m, onClose, onDone }: { m: MeetingCard | null; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!m) return null;
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="w-[calc(100%-1.5rem)] max-w-md">
        <DialogHeader className="text-left"><DialogTitle>Cancel this meeting?</DialogTitle><DialogDescription className="text-base">{m.name}, {fmtDayYear(m.start, m.timezone)} at {fmtTime(m.start, m.timezone)}</DialogDescription></DialogHeader>
        <div className="space-y-2"><Label htmlFor="why">Reason (optional)</Label><Textarea id="why" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
        {error ? <p role="alert" className="text-destructive">{error}</p> : null}
        <DialogFooter className="gap-2">
          <Button variant="outline" className="h-11" disabled={busy} onClick={onClose}>Keep it</Button>
          <Button
            variant="destructive"
            className="h-11"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                await clientPost(API, { action: "cancel", id: m.id, reason });
                onDone();
              } catch (e) {
                setError((e as Error).message);
                setBusy(false);
              }
            }}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Cancel meeting
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
