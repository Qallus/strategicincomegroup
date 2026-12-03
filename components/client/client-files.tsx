"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Ban, CheckCircle2, CloudUpload, Download, FileText, FileUp, Loader2, RotateCcw, Users } from "lucide-react";
import { DataView } from "@/components/dashboard/collection";
import { useDashboardActionToken } from "@/components/layout/dashboard-action-token";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DatePicker } from "@/components/ui/date-picker";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { CATEGORIES, categoryLabel, fileSize } from "@/lib/client/files";
import type { ClientTask, MessagePage, StaffDoc } from "@/lib/client/types";
import { Err, msg } from "./portal-dialogs";
import { ClientPhoto, staffPhotoSrc } from "./photo";
import { PlanTab } from "./plan-tab";
import { dueText } from "./tasks";
import { Thread } from "./thread";
import { postForm, UploadDialog } from "./upload-dialog";

const API = "/api/admin/client-portal/files";
type Data = { docs: StaffDoc[]; people: { contactId: string; name: string }[]; tasks: ClientTask[] };
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
const SOURCE = { staff: "SIG upload", cloud: "From Cloud", client: "Client sent" };

export function ClientFiles({ accountId, contactId, tab, photo }: { accountId: string; contactId: string; tab: string; photo: string | null }) {
  const token = useDashboardActionToken();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [title, setTitle] = useState("");
  const [sharing, setSharing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(`${API}?id=${accountId}`, { headers: { "x-sig-action-token": token }, cache: "no-store" });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return setError(json.error ?? "Couldn't load.");
    setData(json as Data);
    setError("");
  }, [accountId, token]);
  useEffect(() => { void load(); }, [load]);
  const loadMessages = useCallback(async (before?: string): Promise<MessagePage> => {
    const res = await fetch(`/api/admin/client-portal/messages?id=${accountId}${before ? `&before=${encodeURIComponent(before)}` : ""}`, { headers: { "x-sig-action-token": token }, cache: "no-store" });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error ?? "Couldn't load.");
    return json as MessagePage;
  }, [accountId, token]);

  const post = useCallback(async (action: string, body: Record<string, unknown> = {}) => {
    const res = await fetch(API, { method: "POST", headers: { "content-type": "application/json", "x-sig-action-token": token }, body: JSON.stringify({ action, id: accountId, ...body }) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error ?? "That didn't work.");
    if (action !== "open") await load();
    return json as { url?: string };
  }, [accountId, token, load]);

  const back = <Link href="/dashboard/client-portal" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:underline"><ArrowLeft className="h-4 w-4" /> All clients</Link>;
  if (!data) return <div className="space-y-4">{back}{error ? <Err>{error}</Err> : <p className="text-sm text-muted-foreground">Loading…</p>}</div>;

  const open = (d: StaffDoc) => openId(d.id);
  const openId = async (docId: string) => {
    // Opened first, so the browser doesn't block it as a pop-up.
    const w = window.open("", "_blank");
    try {
      const { url } = await post("open", { docId });
      if (w) {
        w.opener = null;
        w.location.href = url!;
      } else window.location.href = url!;
    } catch (e) {
      w?.close();
      setError(msg(e));
    }
  };
  const nameOf = (id: string) => data.people.find((p) => p.contactId === id)?.name ?? "";
  const sharedText = (d: StaffDoc) => (d.sharedWith.length ? d.sharedWith.map((id) => (id === contactId ? "Client" : nameOf(id))).join(", ") : "Hidden");
  const sharingDoc = data.docs.find((d) => d.id === sharing);
  const status = (t: ClientTask) => (t.status === "open" ? (t.due ? dueText(t.due) : "Open") : t.status === "done" ? "Done" : "Canceled");
  return (
    <div className="space-y-4">
      {back}
      {error ? <Err>{error}</Err> : null}
      <Tabs defaultValue={tab}>
        <TabsList><TabsTrigger value="messages">Messages</TabsTrigger><TabsTrigger value="documents">Documents</TabsTrigger><TabsTrigger value="tasks">To-dos</TabsTrigger><TabsTrigger value="plan">Plan</TabsTrigger></TabsList>
        <TabsContent value="messages" className="mt-4">
          <Thread
            side="staff" first={null} load={loadMessages}
            photo={(n) => <ClientPhoto src={staffPhotoSrc(accountId, photo)} name={n} className="h-8 w-8 text-xs" />}
            send={(body, file) => postForm("/api/admin/client-portal/messages", { id: accountId, body, ...(file ? { file } : {}) }, { "x-sig-action-token": token })}
            openFile={(id) => void openId(id)}
            empty="No messages yet."
            note="The client's whole SIG team can see this conversation. Messages can't be changed or deleted."
          />
        </TabsContent>
        <TabsContent value="documents" className="mt-4">
          <DataView<StaffDoc>
            storageKey="client-files" noun={["file", "files"]} defaultView="list" views={["list", "table", "cards"]}
            items={data.docs} getId={(d) => d.id} title={(d) => d.title}
            subtitle={(d) => `${categoryLabel(d.category)} · ${SOURCE[d.source]} · ${fileSize(d.size)}`}
            badge={(d) => <Badge d={d} text={sharedText(d)} />}
            meta={(d) => day(d.at)}
            searchText={(d) => [d.title, d.fileName, categoryLabel(d.category)].join(" ")}
            columns={[
              { id: "title", label: "File", required: true, width: 260, sort: (d) => d.title.toLowerCase(), cell: (d) => <span className="font-medium">{d.title}</span> },
              { id: "category", label: "Category", width: 120, sort: (d) => categoryLabel(d.category), cell: (d) => categoryLabel(d.category) },
              { id: "source", label: "Came from", width: 120, sort: (d) => SOURCE[d.source], cell: (d) => SOURCE[d.source] },
              { id: "shared", label: "Who can see it", width: 200, sort: sharedText, cell: sharedText },
              { id: "opened", label: "Client opened", width: 130, sort: (d) => (d.opened ? 1 : 0), cell: (d) => (d.opened ? "Yes" : "No") },
              { id: "scan", label: "Virus check", width: 130, sort: (d) => (d.scanned ? 1 : 0), cell: (d) => (d.scanned ? "Passed" : "Not scanned") },
              { id: "at", label: "Added", width: 130, sort: (d) => d.at, cell: (d) => day(d.at) },
            ]}
            stats={[
              { label: "Files", value: data.docs.length, icon: FileText },
              { label: "Sent by client", value: data.docs.filter((d) => d.source === "client").length, icon: FileUp },
              { label: "Hidden", value: data.docs.filter((d) => !d.sharedWith.length).length, icon: Ban },
            ]}
            filters={[
              { id: "all", label: "All", test: () => true },
              { id: "client", label: "Client sent", test: (d) => d.source === "client" },
              { id: "hidden", label: "Hidden", test: (d) => !d.sharedWith.length },
            ]}
            selectFilters={[{ id: "category", label: "Category", options: CATEGORIES.map((c) => ({ value: c.value, label: c.label })), get: (d) => d.category }]}
            onOpen={(d) => void open(d)}
            add={{ label: "Share a file", onClick: () => { setTitle(""); setUploading(true); } }}
            actions={[
              { label: "Open", icon: Download, single: true, run: (s) => open(s[0]) },
              { label: "Who can see it", icon: Users, single: true, run: (s) => { setSharing(s[0].id); } },
              { label: "Save to SharePoint", icon: CloudUpload, single: true, run: async (s) => { await post("to_cloud", { docId: s[0].id }); return "Saved to the client's SharePoint folder."; } },
            ]}
            empty="No files yet. Share one, or ask the client for one with a to-do."
          />
        </TabsContent>
        <TabsContent value="plan" className="mt-4"><PlanTab accountId={accountId} /></TabsContent>
        <TabsContent value="tasks" className="mt-4">
          <DataView<ClientTask>
            storageKey="client-tasks" noun={["to-do", "to-dos"]} defaultView="list" views={["list", "table", "cards", "calendar"]}
            items={data.tasks} getId={(t) => t.id} title={(t) => t.title}
            subtitle={(t) => t.details ?? ""}
            searchText={(t) => `${t.title} ${t.details ?? ""}`}
            badge={(t) => <span className="rounded-full bg-muted px-2 py-0.5 text-[11px]">{status(t)}</span>}
            date={(t) => t.due}
            columns={[
              { id: "title", label: "To-do", required: true, width: 300, sort: (t) => t.title.toLowerCase(), cell: (t) => <span className="font-medium">{t.title}</span> },
              { id: "status", label: "Status", width: 160, sort: status, cell: status },
              { id: "due", label: "Due", width: 130, sort: (t) => t.due, cell: (t) => t.due ?? "—" },
              { id: "file", label: "Needs a file", width: 120, sort: (t) => (t.wantsFile ? 1 : 0), cell: (t) => (t.wantsFile ? "Yes" : "No") },
            ]}
            filters={[
              { id: "open", label: "Open", test: (t) => t.status === "open" },
              { id: "done", label: "Done", test: (t) => t.status === "done" },
              { id: "all", label: "All", test: () => true },
            ]}
            add={{ label: "Add to-do", onClick: () => setAdding(true) }}
            actions={[
              { label: "Mark done", icon: CheckCircle2, show: (s) => s.every((t) => t.status === "open"), run: async (s) => { for (const t of s) await post("task_set", { taskId: t.id, status: "done" }); return "Done."; } },
              { label: "Reopen", icon: RotateCcw, show: (s) => s.every((t) => t.status !== "open"), run: async (s) => { for (const t of s) await post("task_set", { taskId: t.id, status: "open" }); return "Reopened."; } },
              { label: "Cancel to-do", icon: Ban, show: (s) => s.every((t) => t.status === "open"), run: async (s) => { for (const t of s) await post("task_set", { taskId: t.id, status: "canceled" }); return "Canceled."; } },
            ]}
            empty="No to-dos yet."
          />
        </TabsContent>
      </Tabs>

      {uploading ? (
        <UploadDialog
          title="Share a file" text="The client can see it right away. Family can't, unless you choose them." button="Share"
          extra={<div className="space-y-2"><Label htmlFor="doc-title" className="text-base">Name the client sees (optional)</Label><Input id="doc-title" className="h-12 text-base" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} /></div>}
          onClose={() => setUploading(false)}
          send={async (file, category) => {
            await postForm(API, { file, category, title, id: accountId }, { "x-sig-action-token": token });
            setUploading(false);
            await load();
          }}
        />
      ) : null}
      <ShareDialog key={sharing ?? "s"} doc={sharingDoc ?? null} people={data.people} onClose={() => setSharing(null)} set={(who, on) => post("share", { docId: sharing, contactId: who, on })} />
      {adding ? <TaskDialog onClose={() => setAdding(false)} save={async (b) => { await post("task_add", b); setAdding(false); }} /> : null}
    </div>
  );
}

function Badge({ d, text }: { d: StaffDoc; text: string }) {
  return (
    <span className="inline-flex shrink-0 flex-wrap items-center gap-1">
      <span className="rounded-full bg-muted px-2 py-0.5 text-[11px]">{text}</span>
      {!d.scanned ? <span className="rounded-full border px-2 py-0.5 text-[11px] text-muted-foreground">Not scanned</span> : null}
    </span>
  );
}

function ShareDialog({ doc, people, onClose, set }: { doc: StaffDoc | null; people: Data["people"]; onClose: () => void; set: (who: string, on: boolean) => Promise<unknown> }) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  if (!doc) return null;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="w-[calc(100%-1.5rem)] max-w-md">
        <DialogHeader className="text-left"><DialogTitle>Who can see it</DialogTitle><DialogDescription>{doc.title}. Turning someone off hides the file right away. Nothing is deleted.</DialogDescription></DialogHeader>
        <ul className="divide-y rounded-lg border">{people.map((p, i) => (
          <li key={p.contactId} className="flex items-center justify-between gap-3 px-4 py-3">
            <Label htmlFor={`sh-${p.contactId}`}>{p.name}<span className="block text-xs font-normal text-muted-foreground">{i ? "Family" : "Client"}</span></Label>
            <Switch
              id={`sh-${p.contactId}`} disabled={Boolean(busy)} checked={doc.sharedWith.includes(p.contactId)}
              onCheckedChange={async (on) => {
                setBusy(p.contactId);
                setError("");
                try { await set(p.contactId, on); } catch (e) { setError(msg(e)); }
                setBusy("");
              }}
            />
          </li>
        ))}</ul>
        {error ? <Err>{error}</Err> : null}
      </DialogContent>
    </Dialog>
  );
}

function TaskDialog({ onClose, save }: { onClose: () => void; save: (b: Record<string, unknown>) => Promise<void> }) {
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [due, setDue] = useState("");
  const [wantsFile, setWantsFile] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] w-[calc(100%-1.5rem)] max-w-md overflow-y-auto">
        <DialogHeader className="text-left"><DialogTitle>Add a to-do</DialogTitle><DialogDescription>The client sees this on their To-dos page.</DialogDescription></DialogHeader>
        <div className="space-y-2"><Label htmlFor="td-title">What do you need?</Label><Input id="td-title" maxLength={200} placeholder="Upload your 2026 tax return" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
        <div className="space-y-2"><Label htmlFor="td-details">Details (optional)</Label><Textarea id="td-details" rows={3} maxLength={2000} value={details} onChange={(e) => setDetails(e.target.value)} /></div>
        <div className="space-y-2"><Label>Due date (optional)</Label><DatePicker value={due} onChange={setDue} /></div>
        <label className="flex items-center gap-3 text-sm"><Checkbox checked={wantsFile} onCheckedChange={(v) => setWantsFile(v === true)} /> Ask for a file</label>
        {error ? <Err>{error}</Err> : null}
        <DialogFooter className="gap-2">
          <Button variant="outline" disabled={busy} onClick={onClose}>Close</Button>
          <Button disabled={busy || !title.trim()} onClick={async () => {
            setBusy(true);
            setError("");
            try { await save({ title, details, due, wantsFile }); } catch (e) { setError(msg(e)); setBusy(false); }
          }}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Add</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
