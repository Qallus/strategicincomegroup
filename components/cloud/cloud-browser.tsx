"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight, ChevronRight, Cloud, Copy, Download, ExternalLink, FolderInput, FolderPlus, HardDrive, Link2, Loader2,
  LogOut, Pencil, RefreshCw, Send, Trash2, UploadCloud, Users, Wand2, X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { DataView, type DataColumn } from "@/components/dashboard/collection";
import { ShareClientDialog } from "./share-client-dialog";
import { FolderPicker } from "./folder-picker";
import { CloudApiError, KindIcon, downloadHref, fmtWhen, uploadFile, useCloudApi } from "./cloud-api";
import { cn } from "@/lib/utils";
import { FILE_KINDS, fileKind, formatBytes, type CloudDrive, type CloudItem, type CloudStatus, type FolderSuggestion } from "@/lib/cloud/types";

// Dashboard → Cloud: SIG's SharePoint libraries and the person's own OneDrive, as the
// signed-in Microsoft 365 user. Same list UI as every SIG page (DataView).

type Listing = { folder: CloudItem; items: CloudItem[]; clients: Record<string, { contactId: string; name: string }> };
type Upload = { id: string; name: string; progress: number; error?: string };
const LAST_DRIVE = "sig.cloud.drive";

export function CloudBrowser() {
  const { get, post } = useCloudApi();
  const [status, setStatus] = useState<CloudStatus | null>(null);
  const [banner, setBanner] = useState<{ text: string; error?: boolean } | null>(null);
  const [drives, setDrives] = useState<CloudDrive[]>([]);
  const [driveId, setDriveId] = useState<string>("");
  const [itemId, setItemId] = useState<string | null>(null);
  const [listing, setListing] = useState<Listing | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hits, setHits] = useState<{ q: string; items: CloudItem[] } | null>(null);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState<CloudItem | null>(null);
  const [renaming, setRenaming] = useState<CloudItem | null>(null);
  const [moving, setMoving] = useState<CloudItem[]>([]);
  const [deleting, setDeleting] = useState<CloudItem[]>([]);
  const [clientShare, setClientShare] = useState<CloudItem | null>(null);
  const [newFolder, setNewFolder] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // Status + messages handed back by the Microsoft sign-in redirect.
  useEffect(() => {
    const url = new URL(window.location.href);
    const err = url.searchParams.get("ms_error");
    if (err) setBanner({ text: err, error: true });
    if (url.searchParams.get("ms_connected")) setBanner({ text: "Microsoft 365 connected." });
    const deepDrive = url.searchParams.get("drive");
    const deepItem = url.searchParams.get("item");
    if (deepDrive) {
      setDriveId(deepDrive);
      setItemId(deepItem);
    }
    if (err || url.searchParams.get("ms_connected")) {
      ["ms_error", "ms_connected"].forEach((k) => url.searchParams.delete(k));
      window.history.replaceState(null, "", url.toString());
    }
    get<CloudStatus>("status").then(setStatus).catch((e) => setBanner({ text: e.message, error: true }));
  }, [get]);

  // Libraries once connected; reopen the last one used.
  useEffect(() => {
    if (!status?.connected) return;
    get<{ drives: CloudDrive[] }>("drives")
      .then(({ drives: list }) => {
        setDrives(list);
        setDriveId((cur) => {
          if (cur && list.some((d) => d.id === cur)) return cur;
          const last = localStorage.getItem(LAST_DRIVE);
          return list.find((d) => d.id === last)?.id ?? list[0]?.id ?? "";
        });
      })
      .catch((e) => setError(e.message));
  }, [status?.connected, get]);

  const load = useCallback(async () => {
    if (!driveId) return;
    setLoading(true);
    setError(null);
    try {
      setListing(await get<Listing>("children", { drive: driveId, item: itemId }));
    } catch (e) {
      if (e instanceof CloudApiError && e.code === "not_connected") setStatus((s) => (s ? { ...s, connected: false } : s));
      setError(e instanceof Error ? e.message : "Couldn't open that folder.");
    } finally {
      setLoading(false);
    }
  }, [driveId, itemId, get]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (driveId) localStorage.setItem(LAST_DRIVE, driveId);
    setHits(null);
  }, [driveId, itemId]);

  const onQueryChange = useCallback(
    async (q: string) => {
      if (q.length < 2 || !driveId) return setHits(null);
      try {
        const { items } = await get<{ items: CloudItem[] }>("search", { drive: driveId, q });
        setHits({ q, items });
      } catch {
        setHits({ q, items: [] });
      }
    },
    [driveId, get],
  );

  const drive = drives.find((d) => d.id === driveId);
  const folder = listing?.folder ?? null;
  const items = hits ? hits.items : listing?.items ?? [];
  const clients = listing?.clients ?? {};
  const crumbs = (folder?.path ?? "").split("/").filter(Boolean);

  const openFolder = (i: CloudItem) => {
    setItemId(i.id);
    if (i.driveId !== driveId) setDriveId(i.driveId);
  };
  const open = (i: CloudItem) => (i.isFolder ? openFolder(i) : setPreview(i));

  async function uploadAll(files: FileList | File[]) {
    if (!driveId || !folder) return;
    const list = Array.from(files);
    const batch = list.map((f) => ({ id: `${Date.now()}-${f.name}-${Math.random()}`, name: f.name, progress: 0 }));
    setUploads((u) => [...u, ...batch]);
    await Promise.all(
      list.map(async (f, n) => {
        const id = batch[n].id;
        try {
          await uploadFile(post, driveId, folder.id, f, (p) => setUploads((u) => u.map((x) => (x.id === id ? { ...x, progress: p } : x))));
          setTimeout(() => setUploads((u) => u.filter((x) => x.id !== id)), 2500);
        } catch (e) {
          setUploads((u) => u.map((x) => (x.id === id ? { ...x, error: e instanceof Error ? e.message : "Upload failed." } : x)));
        }
      }),
    );
    await load();
  }

  async function copyShareLink(i: CloudItem) {
    const { url } = await post<{ url: string }>("share", { drive: i.driveId, item: i.id });
    await navigator.clipboard.writeText(url).catch(() => undefined);
    return "Link copied. It works for people at SIG.";
  }

  function downloadMany(list: CloudItem[]) {
    const files = list.filter((i) => !i.isFolder);
    files.forEach((i, n) =>
      setTimeout(() => {
        const a = document.createElement("a");
        a.href = downloadHref(i);
        a.rel = "noopener";
        document.body.appendChild(a);
        a.click();
        a.remove();
      }, n * 400),
    );
    return files.length ? `Downloading ${files.length} file${files.length === 1 ? "" : "s"}.` : "Folders download from SharePoint (Open in SharePoint).";
  }

  // ── Not set up / not connected ──
  if (!status) {
    return (
      <div className="flex h-48 items-center justify-center text-sm text-muted-foreground">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading Cloud…
      </div>
    );
  }
  if (!status.configured || !status.connected) {
    return (
      <div className="space-y-4">
        {banner ? <Banner banner={banner} onClose={() => setBanner(null)} /> : null}
        <Card>
          <CardContent className="flex flex-col items-center gap-4 p-10 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary"><Cloud className="h-7 w-7" /></span>
            {!status.configured ? (
              <>
                <div>
                  <p className="text-lg font-semibold">Microsoft 365 isn&apos;t set up yet</p>
                  <p className="mx-auto mt-1 max-w-lg text-sm text-muted-foreground">
                    An admin adds SIG&apos;s Microsoft Entra app in Credentials → Microsoft, with the delegated Graph permissions User.Read, Files.ReadWrite.All,
                    Sites.ReadWrite.All and offline_access, plus the SharePoint site URL. Missing: {status.missing.join(", ")}.
                  </p>
                </div>
                <Button asChild variant="outline"><Link href="/dashboard/credentials">Open Credentials</Link></Button>
              </>
            ) : (
              <>
                <div>
                  <p className="text-lg font-semibold">Connect your Microsoft 365 account</p>
                  <p className="mx-auto mt-1 max-w-lg text-sm text-muted-foreground">
                    Cloud opens SIG&apos;s SharePoint files and your OneDrive as you. You&apos;ll only see what Microsoft 365 already lets you see. You only do this once.
                  </p>
                </div>
                <Button asChild><a href="/api/microsoft/connect?returnTo=/dashboard/cloud"><Cloud className="h-4 w-4" /> Connect Microsoft 365</a></Button>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  const columns: DataColumn<CloudItem>[] = [
    {
      id: "name", label: "Name", required: true, width: 340,
      sort: (i) => `${i.isFolder ? 0 : 1}${i.name.toLowerCase()}`,
      exportValue: (i) => i.name,
      cell: (i) => (
        <span className="inline-flex min-w-0 items-center gap-2">
          <KindIcon kind={fileKind(i)} />
          <span className="truncate font-medium">{i.name}</span>
          {clients[i.id] ? <ClientChip name={clients[i.id].name} /> : null}
        </span>
      ),
    },
    { id: "modified", label: "Modified", width: 130, sort: (i) => i.modified, exportValue: (i) => i.modified, cell: (i) => <span className="tabular-nums text-muted-foreground">{fmtWhen(i.modified)}</span> },
    { id: "modified_by", label: "Modified by", width: 170, sort: (i) => i.modifiedBy, cell: (i) => i.modifiedBy ?? "—" },
    { id: "size", label: "Size", width: 100, align: "right", sort: (i) => (i.isFolder ? -1 : i.size), exportValue: (i) => i.size, cell: (i) => (i.isFolder ? <span className="text-muted-foreground">{i.childCount ?? 0} items</span> : formatBytes(i.size)) },
    { id: "type", label: "Type", width: 120, sort: (i) => fileKind(i), cell: (i) => FILE_KINDS.find((k) => k.value === fileKind(i))?.label.replace(/s$/, "") ?? "File" },
    { id: "path", label: "Location", width: 260, defaultHidden: !hits, sort: (i) => i.path, cell: (i) => <span className="text-muted-foreground">{i.path.split("/").slice(0, -1).join("/") || "/"}</span> },
    { id: "created_by", label: "Created by", width: 160, defaultHidden: true, sort: (i) => i.createdBy, cell: (i) => i.createdBy ?? "—" },
  ];

  const weekAgo = Date.now() - 7 * 864e5;
  const modifiers = Array.from(new Set(items.map((i) => i.modifiedBy).filter(Boolean) as string[])).sort();
  const fileBytes = items.reduce((s, i) => s + (i.isFolder ? 0 : i.size ?? 0), 0);

  return (
    <div
      className="relative space-y-4"
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        setDragging(false);
        void uploadAll(e.dataTransfer.files);
      }}
    >
      {banner ? <Banner banner={banner} onClose={() => setBanner(null)} /> : null}

      {/* Library + where am I + who am I */}
      <div className="flex flex-wrap items-center gap-2">
        <Select value={driveId} onValueChange={(v) => { setDriveId(v); setItemId(null); }}>
          <SelectTrigger className="h-9 w-auto min-w-52 gap-2" aria-label="Library">
            {drive?.kind === "onedrive" ? <HardDrive className="h-4 w-4 text-muted-foreground" /> : <Cloud className="h-4 w-4 text-primary" />}
            <SelectValue placeholder="Choose a library" />
          </SelectTrigger>
          <SelectContent>
            {drives.map((d) => (
              <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        {!drives.some((d) => d.kind === "library") && drives.length ? (
          <span className="text-xs text-muted-foreground">{status.siteUrl ? "You don't have access to the SIG Files site yet." : "Add the SharePoint site URL in Credentials → Microsoft to see SIG Files."}</span>
        ) : null}
        <div className="ml-auto flex items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="h-9 gap-2 text-xs text-muted-foreground">
                <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden /> {status.email ?? "Microsoft 365"}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuLabel>Signed in to Microsoft 365 as {status.name ?? status.email}</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={async () => {
                  await post("disconnect").catch(() => undefined);
                  setStatus({ ...status, connected: false });
                }}
              >
                <LogOut className="h-4 w-4" /> Disconnect
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <nav aria-label="Folder path" className="flex flex-wrap items-center gap-1 text-sm">
        <button type="button" onClick={() => setItemId(null)} className={cn("rounded px-1.5 py-0.5 hover:bg-muted", !crumbs.length && "font-semibold")}>
          {drive?.name ?? "Library"}
        </button>
        {crumbs.map((c, i) => (
          <span key={i} className="flex items-center gap-1">
            <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
            {i === crumbs.length - 2 && folder?.parentId ? (
              <button type="button" onClick={() => setItemId(folder.parentId)} className="rounded px-1.5 py-0.5 hover:bg-muted">{c}</button>
            ) : (
              <span className={cn("px-1.5", i === crumbs.length - 1 ? "font-semibold" : "text-muted-foreground")}>{c}</span>
            )}
          </span>
        ))}
        {loading ? <Loader2 className="ml-1 h-3.5 w-3.5 animate-spin text-muted-foreground" /> : null}
        {folder?.webUrl ? (
          <a href={folder.webUrl} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1 text-xs text-primary hover:underline">
            Open in SharePoint <ExternalLink className="h-3 w-3" />
          </a>
        ) : null}
      </nav>

      {error ? <p className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">{error}</p> : null}

      <DataView<CloudItem>
        storageKey="cloud"
        exportName="sig-cloud"
        noun={["item", "items"]}
        defaultView="table"
        views={["list", "table", "cards"]}
        loading={loading}
        items={items}
        getId={(i) => i.id}
        title={(i) => i.name}
        subtitle={(i) => [i.isFolder ? `${i.childCount ?? 0} items` : formatBytes(i.size), i.modifiedBy, hits ? i.path.split("/").slice(0, -1).join("/") : null].filter(Boolean).join(" · ")}
        media={(i) => <KindIcon kind={fileKind(i)} className="h-5 w-5 shrink-0" />}
        badge={(i) => (clients[i.id] ? <ClientChip name={clients[i.id].name} /> : null)}
        meta={(i) => <span className="tabular-nums">{fmtWhen(i.modified)}</span>}
        columns={columns}
        searchText={(i) => [i.name, i.modifiedBy, clients[i.id]?.name, hits && hits.items.includes(i) ? hits.q : ""].join(" ")}
        onQueryChange={onQueryChange}
        stats={[
          { label: hits ? "Search results" : "In this folder", value: items.length, icon: Cloud },
          { label: "Folders", value: items.filter((i) => i.isFolder).length, icon: FolderPlus },
          { label: "Files", value: items.filter((i) => !i.isFolder).length, icon: UploadCloud, hint: formatBytes(fileBytes) },
          ...(drive?.isClients ? [{ label: "Linked to clients", value: Object.keys(clients).length, icon: Users }] : []),
        ]}
        filters={[
          { id: "all", label: "All", test: () => true },
          { id: "folders", label: "Folders", test: (i) => i.isFolder },
          { id: "files", label: "Files", test: (i) => !i.isFolder },
          { id: "recent", label: "Changed this week", test: (i) => Boolean(i.modified && Date.parse(i.modified) > weekAgo) },
        ]}
        selectFilters={[
          { id: "type", label: "Type", options: FILE_KINDS, get: (i) => fileKind(i) },
          { id: "modified_by", label: "Modified by", options: modifiers.map((m) => ({ value: m, label: m })), get: (i) => i.modifiedBy },
        ]}
        date={(i) => i.modified}
        onOpen={open}
        add={{ label: "Upload", onClick: () => fileRef.current?.click() }}
        toolbar={
          <>
            <Button variant="outline" size="sm" className="h-9" onClick={() => setNewFolder(true)} disabled={!folder}>
              <FolderPlus className="h-3.5 w-3.5" /> <span className="hidden sm:inline">New folder</span>
            </Button>
            {drive?.isClients ? (
              <Button variant="outline" size="sm" className="h-9" onClick={() => setSuggesting(true)}>
                <Wand2 className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Suggest links</span>
              </Button>
            ) : null}
            <Button variant="outline" size="sm" className="h-9 w-9 px-0" onClick={() => void load()} title="Refresh" aria-label="Refresh">
              <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
            </Button>
          </>
        }
        actions={[
          { label: "Open", icon: ArrowUpRight, single: true, run: (sel) => open(sel[0]) },
          { label: "Download", icon: Download, run: (sel) => downloadMany(sel) },
          { label: "Copy link", icon: Link2, single: true, run: (sel) => copyShareLink(sel[0]) },
          { label: "Share with client", icon: Send, single: true, show: (sel) => Boolean(sel[0] && !sel[0].isFolder), run: (sel) => { setClientShare(sel[0]); } },
          { label: "Open in SharePoint", icon: ExternalLink, single: true, show: (sel) => Boolean(sel[0]?.webUrl), run: (sel) => { window.open(sel[0].webUrl!, "_blank", "noopener"); } },
          { label: "Rename", icon: Pencil, single: true, run: (sel) => setRenaming(sel[0]) },
          { label: "Move", icon: FolderInput, run: (sel) => setMoving(sel) },
          { label: "Delete", icon: Trash2, destructive: true, run: (sel) => setDeleting(sel) },
        ]}
        empty={
          <div>
            <p className="text-sm font-medium text-foreground">This folder is empty.</p>
            <p className="mt-1 text-sm text-muted-foreground">Drop files anywhere on this page, or use Upload.</p>
          </div>
        }
      />

      <input
        ref={fileRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          const f = e.target.files;
          if (f?.length) void uploadAll(Array.from(f));
          e.target.value = "";
        }}
      />

      {dragging ? (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center rounded-xl border-2 border-dashed border-primary bg-primary/5">
          <p className="rounded-lg bg-background px-4 py-2 text-sm font-medium shadow">Drop to upload to “{folder?.path ? folder.name : drive?.name}”</p>
        </div>
      ) : null}

      {uploads.length ? (
        <div className="fixed bottom-24 left-3 z-40 w-80 max-w-[calc(100%-1.5rem)] space-y-2 rounded-xl border bg-popover p-3 shadow-xl sm:left-6">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Uploading</p>
          {uploads.map((u) => (
            <div key={u.id} className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate">{u.name}</span>
                {u.error ? (
                  <button type="button" aria-label="Dismiss" onClick={() => setUploads((x) => x.filter((y) => y.id !== u.id))}><X className="h-3.5 w-3.5" /></button>
                ) : (
                  <span className="tabular-nums text-muted-foreground">{Math.round(u.progress * 100)}%</span>
                )}
              </div>
              {u.error ? <p className="text-xs text-destructive">{u.error}</p> : (
                <div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${u.progress * 100}%` }} /></div>
              )}
            </div>
          ))}
        </div>
      ) : null}

      <PreviewSheet item={preview} onClose={() => setPreview(null)} onCopyLink={copyShareLink} />

      <NameDialog
        open={newFolder}
        title="New folder"
        label="Folder name"
        confirm="Create folder"
        onClose={() => setNewFolder(false)}
        onSave={async (name) => {
          await post("folder", { drive: driveId, parent: folder?.id ?? null, name });
          await load();
        }}
      />
      <NameDialog
        open={Boolean(renaming)}
        title="Rename"
        label="Name"
        confirm="Rename"
        initial={renaming?.name}
        onClose={() => setRenaming(null)}
        onSave={async (name) => {
          if (!renaming) return;
          await post("rename", { drive: renaming.driveId, item: renaming.id, name });
          await load();
        }}
      />

      <FolderPicker
        open={moving.length > 0}
        onOpenChange={(o) => !o && setMoving([])}
        title={moving.length > 1 ? `Move ${moving.length} items` : `Move “${moving[0]?.name ?? ""}”`}
        description="Choose the folder to move into. Moves stay inside this library."
        confirmLabel="Move here"
        driveId={driveId}
        disabledIds={moving.map((m) => m.id)}
        onPick={async (target) => {
          for (const m of moving) await post("move", { drive: m.driveId, item: m.id, target: target.id });
          await load();
        }}
      />

      {clientShare ? <ShareClientDialog item={clientShare} driveId={clientShare.driveId} onClose={() => setClientShare(null)} onDone={(text) => { setClientShare(null); setBanner({ text }); }} /> : null}

      <ConfirmDelete
        items={deleting}
        onClose={() => setDeleting([])}
        onConfirm={async () => {
          for (const d of deleting) await post("delete", { drive: d.driveId, item: d.id });
          await load();
        }}
      />

      {drive?.isClients ? (
        <SuggestLinks open={suggesting} onClose={() => setSuggesting(false)} onDone={() => void load()} />
      ) : null}
    </div>
  );
}

function ClientChip({ name }: { name: string }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-primary/20 bg-primary/5 px-2 py-0.5 text-[11px] font-medium text-primary">
      <Users className="h-3 w-3" /> {name}
    </span>
  );
}

function Banner({ banner, onClose }: { banner: { text: string; error?: boolean }; onClose: () => void }) {
  return (
    <div className={cn("flex items-center justify-between gap-3 rounded-md border px-3 py-2 text-sm", banner.error ? "border-destructive/30 bg-destructive/10 text-destructive" : "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200")}>
      <span>{banner.text}</span>
      <button type="button" aria-label="Dismiss" onClick={onClose}><X className="h-4 w-4" /></button>
    </div>
  );
}

function PreviewSheet({ item, onClose, onCopyLink }: { item: CloudItem | null; onClose: () => void; onCopyLink: (i: CloudItem) => Promise<string> }) {
  const { post } = useCloudApi();
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    setUrl(null);
    setError(null);
    setCopied(null);
    if (!item) return;
    let live = true;
    post<{ url: string }>("preview", { drive: item.driveId, item: item.id })
      .then((r) => live && setUrl(r.url))
      .catch((e) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [item, post]);

  return (
    <Sheet open={Boolean(item)} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-3xl">
        {item ? (
          <>
            <SheetHeader className="border-b p-4 text-left">
              <div className="flex items-center gap-3">
                <KindIcon kind={fileKind(item)} className="h-6 w-6 shrink-0" />
                <div className="min-w-0">
                  <SheetTitle className="truncate">{item.name}</SheetTitle>
                  <SheetDescription className="truncate">{[formatBytes(item.size), item.modifiedBy, fmtWhen(item.modified)].filter(Boolean).join(" · ")}</SheetDescription>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 pt-2">
                {item.webUrl ? (
                  <Button asChild size="sm"><a href={item.webUrl} target="_blank" rel="noreferrer"><ExternalLink className="h-3.5 w-3.5" /> Open {["word", "excel", "powerpoint"].includes(fileKind(item)) ? "in Office" : "in SharePoint"}</a></Button>
                ) : null}
                <Button asChild size="sm" variant="outline"><a href={downloadHref(item)}><Download className="h-3.5 w-3.5" /> Download</a></Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    try {
                      setCopied(await onCopyLink(item));
                    } catch (e) {
                      setCopied(e instanceof Error ? e.message : "Couldn't make a link.");
                    }
                  }}
                >
                  <Copy className="h-3.5 w-3.5" /> Copy link
                </Button>
              </div>
              {copied ? <p className="pt-1 text-xs text-muted-foreground">{copied}</p> : null}
            </SheetHeader>
            <div className="flex-1 bg-muted/30">
              {url ? (
                <iframe title={`Preview of ${item.name}`} src={url} className="h-full w-full border-0" />
              ) : error ? (
                <p className="p-6 text-sm text-muted-foreground">{error} Use Open or Download instead.</p>
              ) : (
                <div className="flex h-full items-center justify-center text-sm text-muted-foreground"><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading preview…</div>
              )}
            </div>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

function NameDialog({ open, title, label, confirm, initial, onClose, onSave }: {
  open: boolean;
  title: string;
  label: string;
  confirm: string;
  initial?: string;
  onClose: () => void;
  onSave: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (open) {
      setName(initial ?? "");
      setError(null);
    }
  }, [open, initial]);
  const save = async () => {
    if (!name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await onSave(name.trim());
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
        <Input autoFocus aria-label={label} placeholder={label} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void save()} maxLength={200} />
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        <DialogFooter className="gap-2">
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={() => void save()} disabled={busy || !name.trim()}>{busy ? "Saving…" : confirm}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ConfirmDelete({ items, onClose, onConfirm }: { items: CloudItem[]; onClose: () => void; onConfirm: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const folders = items.filter((i) => i.isFolder).length;
  return (
    <Dialog open={items.length > 0} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{items.length > 1 ? `Delete ${items.length} items?` : `Delete “${items[0]?.name ?? ""}”?`}</DialogTitle>
          <DialogDescription>
            {folders ? "Folders are deleted with everything in them. " : ""}Deleted items go to the SharePoint recycle bin, where they can be restored for 93 days.
          </DialogDescription>
        </DialogHeader>
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        <DialogFooter className="gap-2">
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button
            variant="destructive"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await onConfirm();
                onClose();
              } catch (e) {
                setError(e instanceof Error ? e.message : "Delete failed.");
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "Deleting…" : "Delete"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SuggestLinks({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const { get, post } = useCloudApi();
  const [list, setList] = useState<FolderSuggestion[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setList(null);
    setError(null);
    get<{ suggestions: FolderSuggestion[] }>("suggest")
      .then(({ suggestions }) => {
        setList(suggestions);
        setPicked(new Set(suggestions.map((s) => s.folder.id)));
      })
      .catch((e) => setError(e.message));
  }, [open, get]);

  const chosen = useMemo(() => (list ?? []).filter((s) => picked.has(s.folder.id)), [list, picked]);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Link client folders to contacts</DialogTitle>
          <DialogDescription>
            Folders in the Clients library that aren&apos;t linked yet, matched to contacts by Redtail ID (exact) or by &quot;Last, First&quot;. Untick any that look wrong.
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-96 overflow-y-auto rounded-lg border">
          {error ? (
            <p className="p-4 text-sm text-destructive">{error}</p>
          ) : !list ? (
            <div className="flex h-32 items-center justify-center text-sm text-muted-foreground"><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Matching folders…</div>
          ) : !list.length ? (
            <p className="p-4 text-sm text-muted-foreground">Nothing to link: every folder that matches a contact is already linked.</p>
          ) : (
            <ul className="divide-y">
              {list.map((s) => (
                <li key={s.folder.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <Checkbox
                    checked={picked.has(s.folder.id)}
                    onChange={() =>
                      setPicked((p) => {
                        const n = new Set(p);
                        if (n.has(s.folder.id)) n.delete(s.folder.id);
                        else n.add(s.folder.id);
                        return n;
                      })
                    }
                    aria-label={`Link ${s.folder.name}`}
                  />
                  <KindIcon kind="folder" />
                  <span className="min-w-0 flex-1 truncate">{s.folder.name}</span>
                  <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate font-medium">{s.contactName}</span>
                  <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">{s.match === "redtail_id" ? "Redtail ID" : "Name"}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button
            disabled={busy || !chosen.length}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await post("apply_links", { pairs: chosen.map((s) => ({ contactId: s.contactId, driveId: s.folder.driveId, itemId: s.folder.id })) });
                onDone();
                onClose();
              } catch (e) {
                setError(e instanceof Error ? e.message : "Linking failed.");
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "Linking…" : `Link ${chosen.length} folder${chosen.length === 1 ? "" : "s"}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
