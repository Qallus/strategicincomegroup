"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { CheckCircle2, Clock, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CHANGE_FIELDS } from "@/lib/client/profile-fields";
import type { ChangeRequest, ClientProfile } from "@/lib/client/types";
import { CONTACT } from "@/lib/public-site/site-data";
import { PhotoSection } from "./photo";
import { clientPost } from "./questions";

const API = "/api/client/profile";
const labelOf = (k: string) => CHANGE_FIELDS.find((f) => f.key === k)?.label ?? k;
const changeText = (r: ChangeRequest) => Object.entries(r.changes).map(([k, v]) => `${labelOf(k)}: ${v}`);
const STATUS = { open: "Waiting for SIG", done: "Done", declined: "Not changed", canceled: "You canceled it" };
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/Phoenix" });

export function ClientProfileView({ profile }: { profile: ClientProfile }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const waiting = profile.requests?.find((r) => r.status === "open");
  const past = profile.requests?.filter((r) => r.status !== "open") ?? [];
  const cancel = async () => {
    setBusy(true);
    setError("");
    setDone("");
    try {
      await clientPost(API, { action: "cancel", id: waiting!.id });
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
    router.refresh();
  };
  return (
    <div className="space-y-8">
      <div><h1 className="font-serif text-4xl">Profile</h1><p className="mt-2 text-lg text-muted-foreground">Your photo, and how SIG reaches you.</p></div>
      {error ? <p role="alert" className="text-destructive">{error}</p> : null}
      {done ? <p role="status" className="flex items-center gap-3 rounded-xl border border-brand-sage/40 bg-brand-sage/10 p-4 text-base"><CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden /> {done}</p> : null}
      <PhotoSection name={profile.name} photo={profile.photo} />
      <section className="sig-dash-card">
        <dl className="divide-y">
          {[["Name", profile.name], ...CHANGE_FIELDS.map((f) => [f.label, profile.values[f.key]])].filter(([l, v]) => v || l !== "Apartment or unit").map(([l, v]) => (
            <div key={l} className="px-5 py-4 sm:flex sm:gap-6"><dt className="text-base text-muted-foreground sm:w-48 sm:shrink-0">{l}</dt><dd className="min-w-0 break-words text-lg">{v || "Not on file"}</dd></div>
          ))}
        </dl>
        <div className="space-y-3 border-t p-5">
          {!profile.requests ? <p className="text-base text-muted-foreground">Something wrong? Call <a className="font-semibold hover:underline" href={CONTACT.phoneHref}>{CONTACT.phone}</a>.</p>
            : waiting ? (
              <div className="space-y-3">
                <p className="flex items-center gap-2 text-base font-semibold"><Clock className="h-5 w-5 shrink-0 text-gold" aria-hidden /> Change request sent {day(waiting.at)}</p>
                <ul className="space-y-1 text-base">{changeText(waiting).map((t) => <li key={t} className="break-words">{t}</li>)}{waiting.note ? <li className="whitespace-pre-line break-words text-muted-foreground">{waiting.note}</li> : null}</ul>
                <p className="text-base text-muted-foreground">We may call you to check it&rsquo;s really you.</p>
                <Button variant="outline" className="h-12 text-base" disabled={busy} onClick={() => void cancel()}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Cancel request</Button>
              </div>
            ) : <Button className="h-12 text-base" onClick={() => { setDone(""); setError(""); setAsking(true); }}>Ask for a change</Button>}
        </div>
      </section>
      {profile.family.length ? (
        <section className="space-y-3">
          <h2 className="font-serif text-2xl">Family</h2>
          <ul className="sig-dash-card divide-y">{profile.family.map((n, i) => <li key={i} className="px-5 py-4 text-lg">{n}</li>)}</ul>
          <p className="text-base text-muted-foreground">They only see files SIG shares with them. Your messages are private.</p>
        </section>
      ) : null}
      {past.length ? (
        <section className="space-y-3">
          <h2 className="font-serif text-2xl">Past requests</h2>
          <ul className="sig-dash-card divide-y">{past.map((r) => (
            <li key={r.id} className="space-y-1 px-5 py-4 text-base"><p className="font-semibold">{STATUS[r.status]}<span className="ml-2 text-sm font-normal text-muted-foreground">{day(r.at)}</span></p>
              {changeText(r).map((t) => <p key={t} className="break-words">{t}</p>)}
              {r.note ? <p className="whitespace-pre-line break-words text-muted-foreground">{r.note}</p> : null}
              {r.reply ? <p className="whitespace-pre-line break-words">SIG: {r.reply}</p> : null}
            </li>
          ))}</ul>
        </section>
      ) : null}
      {asking ? <Ask values={profile.values} onClose={() => setAsking(false)} onDone={() => { setAsking(false); setDone("Sent. Your SIG team will check it."); router.refresh(); }} /> : null}
    </div>
  );
}

function Ask({ values, onClose, onDone }: { values: Record<string, string>; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState(values);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const changes = Object.fromEntries(Object.entries(v).filter(([k, x]) => x.trim() && x.trim() !== values[k]));
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] w-[calc(100%-1.5rem)] max-w-md overflow-y-auto">
        <DialogHeader className="text-left"><DialogTitle>Ask for a change</DialogTitle><DialogDescription className="text-base">Fix what&rsquo;s wrong. SIG checks it before anything changes. Your sign-in email stays the same.</DialogDescription></DialogHeader>
        {CHANGE_FIELDS.map((f) => (
          <div key={f.key} className="space-y-2"><Label htmlFor={`pf-${f.key}`} className="text-base">{f.label}</Label><Input id={`pf-${f.key}`} className="h-12 text-base" maxLength={f.max} type={f.key === "email" ? "email" : f.key === "phone" ? "tel" : "text"} value={v[f.key] ?? ""} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} /></div>
        ))}
        <div className="space-y-2"><Label htmlFor="pf-note" className="text-base">Anything else? (optional)</Label><Textarea id="pf-note" rows={3} maxLength={1000} className="text-base" placeholder="Such as a new name, or something to remove" value={note} onChange={(e) => setNote(e.target.value)} /></div>
        <p className="text-sm text-muted-foreground">Please don&rsquo;t include account or Social Security numbers.</p>
        {error ? <p role="alert" className="text-destructive">{error}</p> : null}
        <DialogFooter className="gap-2">
          <Button variant="outline" className="h-11" disabled={busy} onClick={onClose}>Close</Button>
          <Button className="h-11" disabled={busy || (!Object.keys(changes).length && !note.trim())} onClick={async () => {
            setBusy(true);
            setError("");
            try {
              await clientPost(API, { action: "ask", changes, note });
              onDone();
            } catch (e) {
              setError((e as Error).message);
              setBusy(false);
            }
          }}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Send to SIG</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
