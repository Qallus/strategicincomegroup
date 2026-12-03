"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { useDashboardActionToken } from "@/components/layout/dashboard-action-token";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FieldSelect } from "@/components/ui/field-select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CATEGORIES } from "@/lib/client/files";
import type { PortalData } from "@/lib/client/types";
import type { CloudItem } from "@/lib/cloud/types";
import { useCloudApi } from "./cloud-api";

/** Copy one Cloud file into a client's private vault. Later changes in SharePoint don't carry over. */
export function ShareClientDialog({ item, driveId, onClose, onDone }: { item: CloudItem; driveId: string; onClose: () => void; onDone: (text: string) => void }) {
  const token = useDashboardActionToken();
  const { post } = useCloudApi();
  const [clients, setClients] = useState<PortalData["clients"] | null>(null);
  const [q, setQ] = useState("");
  const [id, setId] = useState("");
  const [category, setCategory] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    fetch("/api/admin/client-portal", { headers: { "x-sig-action-token": token }, cache: "no-store" })
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error ?? "Couldn't load clients.");
        setClients((j as PortalData).clients);
      })
      .catch((e) => setError((e as Error).message));
  }, [token]);
  const picked = clients?.find((c) => c.id === id);
  const found = (clients ?? []).filter((c) => `${c.name} ${c.email ?? ""}`.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 30);
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] w-[calc(100%-1.5rem)] max-w-md overflow-y-auto">
        <DialogHeader className="text-left"><DialogTitle>Share with client</DialogTitle><DialogDescription>Puts a copy of “{item.name}” in the client&rsquo;s portal.</DialogDescription></DialogHeader>
        {picked ? (
          <div className="flex items-center justify-between gap-3 rounded-lg border px-4 py-3"><span><span className="block font-medium">{picked.name}</span><span className="text-xs text-muted-foreground">{picked.email ?? "No email"}</span></span><Button variant="outline" size="sm" disabled={busy} onClick={() => setId("")}>Change</Button></div>
        ) : clients ? (
          <div className="space-y-2">
            <Input aria-label="Search clients" placeholder="Search clients" value={q} onChange={(e) => setQ(e.target.value)} />
            <div className="max-h-56 overflow-y-auto rounded-md border">{found.length ? found.map((c) => (
              <button key={c.id} type="button" onClick={() => setId(c.id)} className="block w-full border-b px-3 py-2 text-left text-sm last:border-0 hover:bg-accent hover:text-accent-foreground"><span className="block font-medium">{c.name}</span><span className="text-xs opacity-70">{c.email ?? "No email"}</span></button>
            )) : <p className="px-3 py-2 text-sm text-muted-foreground">No portal clients found.</p>}</div>
          </div>
        ) : error ? null : <p className="text-sm text-muted-foreground">Loading…</p>}
        <div className="space-y-2"><Label htmlFor="sc-cat">What is it about?</Label><FieldSelect id="sc-cat" placeholder="Choose one" value={category} onChange={setCategory} options={CATEGORIES.map((c) => ({ value: c.value, label: c.label }))} /></div>
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        <DialogFooter className="gap-2">
          <Button variant="outline" disabled={busy} onClick={onClose}>Close</Button>
          <Button disabled={busy || !picked || !category} onClick={async () => {
            setBusy(true);
            setError("");
            try {
              await post("share_client", { drive: driveId, item: item.id, name: item.name, account: id, category });
              onDone(`Shared “${item.name}” with ${picked!.name}.`);
            } catch (e) {
              setError((e as Error).message);
              setBusy(false);
            }
          }}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Share</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
