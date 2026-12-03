"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Loader2, X } from "lucide-react";
import { ClientPhoto, staffPhotoSrc } from "@/components/client/photo";
import { useDashboardActionToken } from "@/components/layout/dashboard-action-token";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { CLIENT_PAGES } from "@/lib/client/widgets";
import type { AuditRow, PossibleMatch, PortalClient, PortalData, PortalEmployee, TeamRole } from "@/lib/client/types";

export type Post = (action: string, body?: Record<string, unknown>) => Promise<void>;
export type Get = <T>(q?: string) => Promise<T>;
type Found = { id: string; name: string; email: string | null };
const NONE = "none";

export const msg = (e: unknown) => (e instanceof Error ? e.message : "That didn't work.");
export const statusText = (c: PortalClient) =>
  c.status === "active" ? "Active" : c.status === "paused" ? "Paused" : c.invite === "expired" ? "Invite expired" : c.invite === "failed" ? "Email failed" : c.invite === "revoked" ? "Invite canceled" : "Invited";

const ACTIONS: Record<string, string> = {
  signed_in: "Signed in", invited: "Added to the portal", invite_emailed: "Invitation emailed", invite_canceled: "Invitation canceled",
  account_created: "Created their login", terms_accepted: "Accepted the terms", paused: "Access paused", resumed: "Access resumed",
  previewed: "Page previewed by staff", layout_made: "Page made for this client", layout_reset: "Page set back to SIG's default", layout_client_cleared: "Client's own page changes removed",
  two_step_reset: "Two-step login reset", team_changed: "Team changed", family_linked: "Family member linked", family_unlinked: "Family member removed",
  meeting_booked: "Booked a meeting", meeting_moved: "Moved a meeting", meeting_canceled: "Canceled a meeting", event_joined: "Signed up for an event", event_left: "Canceled an event sign-up",
  document_shared: "File shared", document_hidden: "File hidden", document_opened: "File opened", document_uploaded: "Sent SIG a file", document_to_cloud: "File saved to SharePoint",
  task_added: "To-do added", task_done: "To-do finished", task_reopened: "To-do reopened", task_canceled: "To-do canceled",
  message_sent: "Message sent", messages_opened: "Messages read by staff",
  texts_on: "Turned on texts", texts_off: "Turned off texts",
  photo_changed: "Changed their photo", photo_removed: "Photo removed",
  plan_changed: "My Plan updated", change_requested: "Asked to change details", change_canceled: "Canceled a change request", change_done: "Details changed", change_declined: "Change request turned down",
  record_linked: "Website meeting or sign-up linked", record_unlinked: "Meeting or sign-up unlinked",
};

export function Err({ children }: { children: React.ReactNode }) {
  return <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{children}</p>;
}

function ContactSearch({ get, onPick, skip = [] }: { get: Get; onPick: (c: Found) => void; skip?: string[] }) {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Found[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (q.trim().length < 2) {
      setRows(null);
      return;
    }
    let live = true;
    const t = setTimeout(() => {
      get<{ contacts: Found[] }>(`?contacts=${encodeURIComponent(q)}`)
        .then((r) => { if (live) { setRows(r.contacts); setError(""); } })
        .catch((e) => { if (live) setError(msg(e)); });
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [q, get]);
  const shown = rows?.filter((r) => !skip.includes(r.id));
  return (
    <div className="space-y-2">
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search contacts by name or email" aria-label="Search contacts" />
      {error ? <Err>{error}</Err> : null}
      {shown ? (
        <div className="max-h-56 overflow-y-auto rounded-md border">
          {shown.length ? shown.map((r) => (
            <button key={r.id} type="button" onClick={() => onPick(r)} className="block w-full border-b px-3 py-2 text-left text-sm last:border-0 hover:bg-accent hover:text-accent-foreground">
              <span className="block font-medium">{r.name}</span>
              <span className="text-xs opacity-70">{r.email ?? "No email"}</span>
            </button>
          )) : <p className="px-3 py-2 text-sm text-muted-foreground">No contacts found.</p>}
        </div>
      ) : null}
    </div>
  );
}

export function InviteDialog({ open, portalOn, onClose, get, post }: { open: boolean; portalOn: boolean; onClose: () => void; get: Get; post: Post }) {
  const [pick, setPick] = useState<Found | null>(null);
  const [testChoice, setTest] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const test = !portalOn || testChoice;
  const close = () => { setPick(null); setError(""); setTest(false); onClose(); };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && close()}>
      <DialogContent className="w-[calc(100%-1.5rem)] max-w-lg">
        <DialogHeader className="text-left">
          <DialogTitle>Invite a client</DialogTitle>
          <DialogDescription>They get an email with a link that works once, for 7 days.</DialogDescription>
        </DialogHeader>
        {pick ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3 rounded-md border p-3 text-sm">
              <span><strong className="block">{pick.name}</strong>{pick.email ?? "No email. Add one in Contacts first."}</span>
              <Button variant="outline" size="sm" onClick={() => { setPick(null); setError(""); }}>Change</Button>
            </div>
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="is-test">This is a test client</Label>
              <Switch id="is-test" checked={test} onCheckedChange={setTest} disabled={!portalOn} />
            </div>
          </div>
        ) : <ContactSearch get={get} onPick={setPick} />}
        {error ? <Err>{error}</Err> : null}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={close} disabled={busy}>Cancel</Button>
          <Button
            disabled={!pick?.email || busy}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                await post("invite", { contactId: pick!.id, isTest: test });
                close();
              } catch (e) {
                setError(msg(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Send invitation
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PersonSelect({ value, employees, empty, disabled, label, onChange }: {
  value: string | null; employees: PortalEmployee[]; empty: string; disabled?: boolean; label: string; onChange: (id: string | null) => void;
}) {
  return (
    <Select value={value ?? NONE} disabled={disabled} onValueChange={(v) => onChange(v === NONE ? null : v)}>
      <SelectTrigger aria-label={label}><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>{empty}</SelectItem>
        {employees.map((e) => <SelectItem key={e.id} value={e.id}>{e.name}{e.hasLogin ? "" : " (no login yet)"}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

export function ClientDialog({ client, employees, canEdit, onClose, get, post, reload }: {
  reload: () => Promise<void>; client: PortalClient | null; employees: PortalEmployee[]; canEdit: boolean; onClose: () => void; get: Get; post: Post;
}) {
  const token = useDashboardActionToken();
  const [audit, setAudit] = useState<AuditRow[] | null>(null);
  const [matches, setMatches] = useState<PossibleMatch[]>([]);
  const [adding, setAdding] = useState(false);
  const [relation, setRelation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const id = client?.id;
  const loadAudit = useCallback(() => {
    if (id) get<{ rows: PossibleMatch[] }>(`?matches=${id}`).then((r) => setMatches(r.rows)).catch((e) => setError(msg(e)));
    if (id) get<{ rows: AuditRow[] }>(`?audit=${id}`).then((r) => setAudit(r.rows)).catch((e) => setError(msg(e)));
  }, [id, get]);
  useEffect(loadAudit, [loadAudit]);
  const run = async (action: string, body: Record<string, unknown>) => {
    setBusy(true);
    setError("");
    try {
      await post(action, { id, ...body });
      loadAudit();
    } catch (e) {
      setError(msg(e));
    } finally {
      setBusy(false);
    }
  };
  const removePhoto = async () => {
    setBusy(true);
    setError("");
    const r = await fetch(`/api/admin/client-portal/photo?id=${id}`, { method: "DELETE", headers: { "x-sig-action-token": token } }).catch(() => null);
    if (r?.ok) {
      await reload();
      loadAudit();
    } else setError("That didn't work.");
    setBusy(false);
  };
  if (!client) return null;
  const team = (role: TeamRole, label: string) => {
    const t = client[role];
    return (
      <div className="space-y-1.5">
        <Label>{label}</Label>
        <PersonSelect
          label={label}
          employees={employees}
          disabled={!canEdit || busy}
          value={t?.source === "staff" ? t.employeeId : null}
          empty={t?.source === "redtail" ? `${t.name} (from Redtail)` : "Use Redtail"}
          onChange={(e) => run("team", { role, employeeId: e })}
        />
      </div>
    );
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] w-[calc(100%-1.5rem)] max-w-xl overflow-y-auto">
        <div className="flex flex-wrap items-center gap-4">
          <ClientPhoto src={staffPhotoSrc(client.id, client.photo)} name={client.name} className="h-16 w-16 text-xl" />
          <DialogHeader className="min-w-0 flex-1 text-left">
            <DialogTitle>{client.name}</DialogTitle>
            <DialogDescription className="break-words">{client.email ?? "No email"} · {statusText(client)}</DialogDescription>
          </DialogHeader>
          {client.photo ? <Button size="sm" variant="outline" disabled={busy} onClick={() => void removePhoto()}>Remove photo</Button> : null}
        </div>
        {error ? <Err>{error}</Err> : null}
        <div className="grid gap-4 sm:grid-cols-2">{team("planner", "Planner (CFP)")}{team("csa", "CSA")}</div>

        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold">Family</h3>
            {canEdit ? <Button size="sm" variant="outline" onClick={() => setAdding(!adding)}>{adding ? "Cancel" : "Link a person"}</Button> : null}
          </div>
          <p className="text-xs text-muted-foreground">Linking doesn&rsquo;t share anything by itself.</p>
          {client.household?.members.filter((m) => m.contactId !== client.contactId).map((m) => (
            <div key={m.contactId} className="flex items-center justify-between rounded-md border px-3 py-2 text-sm">
              <span>{m.name}{m.relationship ? <span className="text-muted-foreground"> · {m.relationship}</span> : null}</span>
              {canEdit ? (
                <Button size="sm" variant="ghost" disabled={busy} aria-label={`Remove ${m.name}`} onClick={() => run("family_remove", { contactId: m.contactId })}><X className="h-4 w-4" /></Button>
              ) : null}
            </div>
          ))}
          {adding ? (
            <div className="space-y-2 rounded-md border p-3">
              <Input value={relation} onChange={(e) => setRelation(e.target.value)} placeholder="Relationship, such as Spouse" aria-label="Relationship" />
              <ContactSearch get={get} skip={[client.contactId]} onPick={async (c) => { await run("family_add", { contactId: c.id, relationship: relation }); setAdding(false); setRelation(""); }} />
            </div>
          ) : null}
        </section>

        {matches.length ? (
          <section className="space-y-2">
            <h3 className="font-semibold">Meetings and events</h3>
            <p className="text-xs text-muted-foreground">Same email or name. Spouses can share an email, so check before linking.</p>
            {matches.map((m) => (
              <div key={m.kind + m.id} className="flex items-center justify-between gap-3 rounded-md border px-3 py-2 text-sm">
                <span className="min-w-0"><span className="block font-medium">{m.title}</span><span className="text-xs text-muted-foreground">{[m.name, m.email, m.start ? new Date(m.start).toLocaleDateString() : ""].filter(Boolean).join(" · ")}</span></span>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => run("match", { kind: m.kind, recordId: m.id, on: !m.linked })}>{m.linked ? "Unlink" : "This is theirs"}</Button>
              </div>
            ))}
          </section>
        ) : null}

        <section className="space-y-2">
          <h3 className="font-semibold">Activity</h3>
          {audit?.length ? (
            <ul className="max-h-56 divide-y overflow-y-auto rounded-md border text-sm">
              {audit.map((r) => (
                <li key={r.id} className="flex justify-between gap-3 px-3 py-2">
                  <span>{ACTIONS[r.action] ?? r.action}<span className="text-muted-foreground"> · {r.actor}</span></span>
                  <span className="shrink-0 text-xs text-muted-foreground">{new Date(r.at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted-foreground">{audit ? "Nothing yet." : "Loading…"}</p>}
        </section>
      </DialogContent>
    </Dialog>
  );
}

export function ResetDialog({ client, onClose, post }: { client: PortalClient | null; onClose: () => void; post: Post }) {
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Dialog open={Boolean(client)} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="w-[calc(100%-1.5rem)] max-w-md">
        <DialogHeader className="text-left">
          <DialogTitle>Reset two-step login for {client?.name}?</DialogTitle>
          <DialogDescription>They&rsquo;ll be signed out and set up a new phone app next time. Someone pretending to be a client may ask for this.</DialogDescription>
        </DialogHeader>
        <label htmlFor="verified" className="flex items-start gap-3 text-sm">
          <Checkbox id="verified" checked={checked} onCheckedChange={(v) => setChecked(v === true)} className="mt-0.5" />
          I called them on a number we already had and checked who they are.
        </label>
        {error ? <Err>{error}</Err> : null}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button
            variant="destructive"
            disabled={!checked || busy}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                await post("reset_two_step", { id: client!.id, verified: true });
                onClose();
              } catch (e) {
                setError(msg(e));
                setBusy(false);
              }
            }}
          >
            Reset
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function Advisors({ data, post }: { data: PortalData; post: Post }) {
  const [error, setError] = useState("");
  return (
    <div className="max-w-2xl space-y-3">
      <p className="text-sm text-muted-foreground">Match each advisor name in Redtail to a team member. Writing Advisor becomes the planner, and Servicing Advisor becomes the CSA.</p>
      {error ? <Err>{error}</Err> : null}
      {data.aliases.length ? data.aliases.map((a) => (
        <div key={a.name} className="grid items-center gap-2 rounded-md border p-3 sm:grid-cols-2">
          <span className="text-sm font-medium">{a.name}</span>
          <PersonSelect
            label={`Team member for ${a.name}`}
            employees={data.employees}
            value={a.employeeId}
            empty="Not matched"
            onChange={(e) => post("alias", { name: a.name, employeeId: e }).then(() => setError("")).catch((x) => setError(msg(x)))}
          />
        </div>
      )) : <p className="rounded-md border p-4 text-sm text-muted-foreground">No advisor names have come from Redtail yet. You can set each client&rsquo;s team by hand.</p>}
    </div>
  );
}

export function PortalPages({ data, post }: { data: PortalData; post: Post }) {
  const [error, setError] = useState("");
  return (
    <div className="max-w-2xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-4">
        <div><p className="font-semibold">Default page</p><p className="text-sm text-muted-foreground">The Overview every client starts with.</p></div>
        <Button asChild variant="outline"><Link href="/dashboard/client-portal/layout-editor">Edit</Link></Button>
      </div>
      {error ? <Err>{error}</Err> : null}
      {CLIENT_PAGES.map((p) => (
        <div key={p.id} className="flex items-center justify-between gap-4 rounded-md border p-4">
          <Label htmlFor={`page-${p.id}`}>{p.label}</Label>
          <Switch id={`page-${p.id}`} checked={!data.settings.pagesOff.includes(p.id)} onCheckedChange={(on) => void post("page", { page: p.id, on }).then(() => setError("")).catch((x) => setError(msg(x)))} />
        </div>
      ))}
    </div>
  );
}

export function PortalSettings({ data, post }: { data: PortalData; post: Post }) {
  const [enabled, setEnabled] = useState(data.settings.enabled);
  const [textAlerts, setTextAlerts] = useState(data.settings.textAlerts);
  const [terms, setTerms] = useState(data.settings.termsBody);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div className="max-w-2xl space-y-5">
      <div className="flex items-center justify-between gap-4 rounded-md border p-4">
        <Label htmlFor="portal-on">
          <span className="block font-semibold">Portal open to clients</span>
          <span className="text-sm font-normal text-muted-foreground">Keep this off until compliance approves the terms.</span>
        </Label>
        <Switch id="portal-on" checked={enabled} onCheckedChange={setEnabled} />
      </div>
      <div className="flex items-center justify-between gap-4 rounded-md border p-4">
        <Label htmlFor="portal-texts">
          <span className="block font-semibold">Text alerts</span>
          <span className="text-sm font-normal text-muted-foreground">{textAlerts === null ? "Not ready yet. Run the settings SQL file first." : "Clients can ask for a text about new messages, files and to-dos. Keep this off until compliance approves the wording."}</span>
        </Label>
        <Switch id="portal-texts" disabled={textAlerts === null} checked={textAlerts === true} onCheckedChange={setTextAlerts} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="terms">Portal terms (version {data.settings.termsVersion})</Label>
        <Textarea id="terms" rows={12} value={terms} onChange={(e) => setTerms(e.target.value)} placeholder="Paste the compliance-approved terms" />
        <p className="text-xs text-muted-foreground">If you change the wording, every client is asked to accept again.</p>
      </div>
      {error ? <Err>{error}</Err> : null}
      {note ? <p className="text-sm text-muted-foreground">{note}</p> : null}
      <Button
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError("");
          setNote("");
          try {
            await post("settings", { enabled, termsBody: terms, textAlerts });
            setNote("Saved.");
          } catch (e) {
            setError(msg(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        Save
      </Button>
    </div>
  );
}
