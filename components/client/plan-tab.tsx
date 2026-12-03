"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { useDashboardActionToken } from "@/components/layout/dashboard-action-token";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DatePicker } from "@/components/ui/date-picker";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FieldSelect } from "@/components/ui/field-select";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CHANGE_FIELDS } from "@/lib/client/profile-fields";
import type { ChangeRequest, StaffPlan } from "@/lib/client/types";
import { PHASES, SOLUTIONS } from "@/lib/public-site/site-data";
import { Err, msg } from "./portal-dialogs";

const API = "/api/admin/client-portal/plan";
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
const STATUS = { open: "Waiting", done: "Done", declined: "Not changed", canceled: "Client canceled" };
const label = (k: string) => CHANGE_FIELDS.find((f) => f.key === k)?.label ?? k;

/** Staff: one client's plan, and the details they asked SIG to change. */
export function PlanTab({ accountId }: { accountId: string }) {
  const token = useDashboardActionToken();
  const [data, setData] = useState<StaffPlan | null>(null);
  const [phase, setPhase] = useState("0");
  const [review, setReview] = useState("");
  const [services, setServices] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [deciding, setDeciding] = useState<{ r: ChangeRequest; done: boolean } | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`${API}?id=${accountId}`, { headers: { "x-sig-action-token": token }, cache: "no-store" });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error ?? "Couldn't load.");
    const d = json as StaffPlan;
    setData(d);
    return d;
  }, [accountId, token]);
  useEffect(() => {
    load().then((d) => {
      setPhase(String(d.plan.phase ?? 0));
      setReview(d.plan.nextReview ?? "");
      setServices(d.plan.services);
    }).catch((e) => setError(msg(e)));
  }, [load]);
  const post = async (body: Record<string, unknown>) => {
    const res = await fetch(API, { method: "POST", headers: { "content-type": "application/json", "x-sig-action-token": token }, body: JSON.stringify({ id: accountId, ...body }) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error ?? "That didn't work.");
    await load();
  };
  if (!data) return error ? <Err>{error}</Err> : <p className="text-sm text-muted-foreground">Loading…</p>;
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="space-y-4 rounded-xl border p-5">
        <div><h2 className="font-semibold">My Plan</h2><p className="text-sm text-muted-foreground">The client sees this on their My Plan page.</p></div>
        <div className="space-y-2"><Label htmlFor="pl-phase">Phase of wealth</Label><FieldSelect id="pl-phase" value={phase} onChange={setPhase} options={[{ value: "0", label: "Not set" }, ...PHASES.map((p, i) => ({ value: String(i + 1), label: `${p.n}. ${p.name}` }))]} /></div>
        <div className="space-y-2"><Label>Next review</Label><DatePicker value={review} onChange={setReview} /></div>
        <fieldset className="space-y-2"><legend className="mb-2 text-sm font-medium">Services they use</legend>{SOLUTIONS.map((s) => (
          <label key={s.href} className="flex items-center gap-3 text-sm"><Checkbox checked={services.includes(s.href)} onCheckedChange={(v) => setServices(v === true ? [...services, s.href] : services.filter((x) => x !== s.href))} /> {s.title}</label>
        ))}</fieldset>
        {error ? <Err>{error}</Err> : null}
        <div className="flex items-center gap-3">
          <Button disabled={busy} onClick={async () => {
            setBusy(true);
            setError("");
            setNote("");
            try { await post({ action: "save", phase: Number(phase), nextReview: review, services }); setNote("Saved."); } catch (e) { setError(msg(e)); }
            setBusy(false);
          }}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Save</Button>
          <span role="status" className="text-sm text-muted-foreground">{note}</span>
        </div>
      </section>
      <section className="space-y-4 rounded-xl border p-5">
        <div><h2 className="font-semibold">Change requests</h2><p className="text-sm text-muted-foreground">Details this client asked SIG to fix.</p></div>
        {data.requests.length ? (
          <ul className="divide-y">{data.requests.map((r) => (
            <li key={r.id} className="space-y-2 py-3 text-sm">
              <p className="flex flex-wrap items-center gap-2"><span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${r.status === "open" ? "bg-brand-gold/20" : "bg-muted"}`}>{STATUS[r.status]}</span><span className="text-muted-foreground">{day(r.at)}</span></p>
              {Object.entries(r.changes).map(([k, v]) => <p key={k} className="break-words"><span className="font-medium">{label(k)}:</span> {r.status === "open" ? <span className="text-muted-foreground line-through">{data.current[k] || "none"}</span> : null} {v}</p>)}
              {r.note ? <p className="whitespace-pre-line break-words text-muted-foreground">{r.note}</p> : null}
              {r.reply ? <p className="whitespace-pre-line break-words">Reply: {r.reply}</p> : null}
              {r.status === "open" ? <div className="flex gap-2"><Button size="sm" onClick={() => setDeciding({ r, done: true })}>Make the change</Button><Button size="sm" variant="outline" onClick={() => setDeciding({ r, done: false })}>Don&rsquo;t change</Button></div> : null}
            </li>
          ))}</ul>
        ) : <p className="text-sm text-muted-foreground">None yet.</p>}
      </section>
      {deciding ? <Decide key={deciding.r.id} done={deciding.done} hasChanges={Object.keys(deciding.r.changes).length > 0} inRedtail={data.inRedtail} onClose={() => setDeciding(null)} save={async (reply, checked) => { await post({ action: "decide", requestId: deciding.r.id, done: deciding.done, checked, reply }); setDeciding(null); }} /> : null}
    </div>
  );
}

function Decide({ done, hasChanges, inRedtail, onClose, save }: { done: boolean; hasChanges: boolean; inRedtail: boolean; onClose: () => void; save: (reply: string, checked: boolean) => Promise<void> }) {
  const [reply, setReply] = useState("");
  const [called, setCalled] = useState(false);
  const [redtail, setRedtail] = useState(!inRedtail);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="w-[calc(100%-1.5rem)] max-w-md">
        <DialogHeader className="text-left"><DialogTitle>{done ? "Make the change" : "Don't change"}</DialogTitle><DialogDescription>{done ? `${hasChanges ? "This saves the new details in SIG." : "This marks the request done. Make the change by hand first."} Someone pretending to be a client may ask for this, so check first.` : "Nothing changes. The client sees your reply."}</DialogDescription></DialogHeader>
        {done ? (
          <div className="space-y-3">
            <label className="flex items-start gap-3 text-sm"><Checkbox className="mt-0.5" checked={called} onCheckedChange={(v) => setCalled(v === true)} /> I called them on a number we already had and checked who they are.</label>
            {inRedtail ? <label className="flex items-start gap-3 text-sm"><Checkbox className="mt-0.5" checked={redtail} onCheckedChange={(v) => setRedtail(v === true)} /> I made the same change in Redtail. If not, the next sync will undo it.</label> : null}
          </div>
        ) : null}
        <div className="space-y-2"><Label htmlFor="dc-reply">Reply to the client (optional)</Label><Textarea id="dc-reply" rows={3} maxLength={1000} value={reply} onChange={(e) => setReply(e.target.value)} /></div>
        {error ? <Err>{error}</Err> : null}
        <DialogFooter className="gap-2">
          <Button variant="outline" disabled={busy} onClick={onClose}>Close</Button>
          <Button disabled={busy || (done && !(called && redtail))} onClick={async () => {
            setBusy(true);
            setError("");
            try { await save(reply, called); } catch (e) { setError(msg(e)); setBusy(false); }
          }}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {done ? "Save the change" : "Send"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
