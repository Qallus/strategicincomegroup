"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { CalendarDays, CheckCircle2, Loader2, MapPin } from "lucide-react";
import { fmtDayYear, fmtTime, tzName } from "@/components/booking/format";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FieldSelect } from "@/components/ui/field-select";
import { Label } from "@/components/ui/label";
import type { ClientEvent } from "@/lib/client/types";
import { CONTACT } from "@/lib/public-site/site-data";
import { clientPost, Questions, unanswered, type Answers } from "./questions";

const API = "/api/client/events";

export function ClientEvents({ events }: { events: ClientEvent[] }) {
  const router = useRouter();
  const [joining, setJoining] = useState<ClientEvent | null>(null);
  const [leaving, setLeaving] = useState<ClientEvent | null>(null);
  const [done, setDone] = useState("");
  const finish = (text: string) => {
    setJoining(null);
    setLeaving(null);
    setDone(text);
    router.refresh();
  };
  const now = events.filter((e) => !e.past && !e.canceled);
  const old = events.filter((e) => e.mine && (e.past || e.canceled)).reverse();
  return (
    <div className="space-y-6">
      <div><h1 className="font-serif text-4xl">Events</h1><p className="mt-2 text-lg text-muted-foreground">SIG events you can join.</p></div>
      {done ? <p role="status" className="flex items-center gap-3 rounded-xl border border-brand-sage/40 bg-brand-sage/10 p-4 text-base"><CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden /> {done}</p> : null}
      {now.length ? (
        <div className="grid gap-5 lg:grid-cols-2 2xl:grid-cols-3">{now.map((e) => (
          <article key={e.id} className="sig-dash-card flex flex-col overflow-hidden">
            {e.image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={e.image} alt="" className="h-44 w-full object-cover" />
            ) : null}
            <div className="flex flex-1 flex-col gap-3 p-5 text-base sm:p-6">
              {e.mine ? <p className="inline-flex items-center gap-2 font-semibold"><CheckCircle2 className="h-5 w-5" aria-hidden /> {e.mine.status === "waitlisted" ? "You're on the waitlist" : "You're signed up"}{e.mine.people > 1 ? ` (${e.mine.people} people)` : ""}</p> : null}
              <h2 className="font-serif text-2xl leading-snug">{e.title}</h2>
              <p className="flex items-start gap-2 text-muted-foreground"><CalendarDays className="mt-1 h-4 w-4 shrink-0" aria-hidden /> <span>{fmtDayYear(e.start, e.timezone)}<br />{fmtTime(e.start, e.timezone)}{e.end ? ` – ${fmtTime(e.end, e.timezone)}` : ""} ({tzName(e.timezone)})</span></p>
              <p className="flex items-start gap-2 text-muted-foreground"><MapPin className="mt-1 h-4 w-4 shrink-0" aria-hidden /> {e.place}</p>
              {e.summary ? <p>{e.summary}</p> : null}
              {e.price ? <p>Cost: ${e.price.toFixed(2)}</p> : null}
              {e.note ? <p className="rounded-lg bg-muted p-3">{e.note}</p> : null}
              <div className="mt-auto flex flex-wrap gap-2 pt-2">
                {e.joinUrl ? <Button asChild className="h-12 text-base"><a href={e.joinUrl} target="_blank" rel="noopener noreferrer">Join online</a></Button> : null}
                {e.mine ? (e.mine.canCancel ? <Button variant="outline" className="h-12 text-base" onClick={() => { setDone(""); setLeaving(e); }}>Cancel my spot</Button> : null)
                  : e.joinable ? <Button className="h-12 text-base" onClick={() => { setDone(""); setJoining(e); }}>{e.full ? "Join the waitlist" : "Sign up"}</Button>
                  : <p className="text-muted-foreground">{!e.needsSignUp ? "No sign-up needed. Just come." : e.full ? <>This event is full. Call <a className="font-semibold hover:underline" href={CONTACT.phoneHref}>{CONTACT.phone}</a>.</> : "Sign-up is closed."}</p>}
              </div>
            </div>
          </article>
        ))}</div>
      ) : <p className="sig-dash-card p-6 text-lg text-muted-foreground">No events right now. Check back soon.</p>}
      {old.length ? (
        <section className="space-y-3">
          <h2 className="font-serif text-2xl">Events you joined</h2>
          <ul className="sig-dash-card divide-y">{old.map((e) => <li key={e.id} className="px-5 py-4 text-base"><span className="block font-medium">{e.title}{e.canceled ? " (canceled)" : ""}</span><span className="text-sm text-muted-foreground">{fmtDayYear(e.start, e.timezone)}</span></li>)}</ul>
        </section>
      ) : null}
      <Join key={joining?.id ?? "j"} e={joining} onClose={() => setJoining(null)} onDone={finish} />
      <Leave key={leaving?.id ?? "l"} e={leaving} onClose={() => setLeaving(null)} onDone={finish} />
    </div>
  );
}

type Props = { e: ClientEvent | null; onClose: () => void; onDone: (text: string) => void };

function useSave() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return { busy, error, run };
}

function Join({ e, onClose, onDone }: Props) {
  const [people, setPeople] = useState("1");
  const [answers, setAnswers] = useState<Answers>({});
  const { busy, error, run } = useSave();
  if (!e) return null;
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] w-[calc(100%-1.5rem)] max-w-md overflow-y-auto">
        <DialogHeader className="text-left"><DialogTitle>{e.full ? "Join the waitlist" : "Sign up"}</DialogTitle><DialogDescription className="text-base">{e.title}, {fmtDayYear(e.start, e.timezone)}</DialogDescription></DialogHeader>
        {e.maxParty > 1 ? <div className="space-y-2"><Label htmlFor="people" className="text-base">How many people, with you?</Label><FieldSelect id="people" className="h-12 text-base" value={people} onChange={setPeople} options={Array.from({ length: Math.min(e.maxParty, 50) }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))} /></div> : null}
        <Questions questions={e.questions} answers={answers} onChange={setAnswers} prefix="ev" />
        {error ? <p role="alert" className="text-destructive">{error}</p> : null}
        <DialogFooter className="gap-2">
          <Button variant="outline" className="h-11" disabled={busy} onClick={onClose}>Close</Button>
          <Button
            className="h-11"
            disabled={busy || unanswered(e.questions, answers)}
            onClick={() => run(async () => {
              const r = await clientPost<{ waitlisted: boolean }>(API, { action: "join", slug: e.slug, people: Number(people), answers });
              onDone(r.waitlisted ? "You're on the waitlist. We'll reach out if a spot opens." : `You're signed up for ${e.title}.`);
            })}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {e.full ? "Join the waitlist" : "Sign up"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Leave({ e, onClose, onDone }: Props) {
  const { busy, error, run } = useSave();
  if (!e?.mine) return null;
  const id = e.mine.id;
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="w-[calc(100%-1.5rem)] max-w-md">
        <DialogHeader className="text-left"><DialogTitle>Cancel your spot?</DialogTitle><DialogDescription className="text-base">{e.title}, {fmtDayYear(e.start, e.timezone)}</DialogDescription></DialogHeader>
        {error ? <p role="alert" className="text-destructive">{error}</p> : null}
        <DialogFooter className="gap-2">
          <Button variant="outline" className="h-11" disabled={busy} onClick={onClose}>Keep it</Button>
          <Button variant="destructive" className="h-11" disabled={busy} onClick={() => run(async () => { await clientPost(API, { action: "leave", id }); onDone("Your spot is canceled."); })}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Cancel my spot</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
