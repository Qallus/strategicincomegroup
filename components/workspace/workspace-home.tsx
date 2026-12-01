"use client";

import { useCallback, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import { Plus, FolderPlus, Star, StarOff, Pencil, Archive, Trash2, FileText, LayoutTemplate, LayoutDashboard, ChevronDown, Eye, ArrowUpRight, Files, Users, ArchiveRestore } from "lucide-react";
import { getTemplateContent } from "@/lib/workspace/templates";

const WorkspaceReadOnlyPreview = dynamic(() => import("@/components/workspace/plate-editor").then((m) => m.WorkspaceReadOnlyPreview), {
  ssr: false,
  loading: () => <div className="p-6 text-center text-sm text-muted-foreground">Loading preview…</div>,
});
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuLabel } from "@/components/ui/dropdown-menu";
import { useDashboardActionToken } from "@/components/layout/dashboard-action-token";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DataView, type DataColumn } from "@/components/dashboard/collection";
import { cn } from "@/lib/utils";
import { ShareControl } from "@/components/workspace/share-control";
import type { WorkspaceDocListItem, WorkspaceFolder } from "@/lib/workspace/types";

// Notes & Docs. Documents and Archived use the same DataView as every SIG list
// (stats, search, multi-select filters, List · Table · Cards · Board · Calendar,
// checkboxes and the quick-action bar). Templates stay a gallery.

type Tab = "documents" | "templates" | "archived";
type ArchivedItem = WorkspaceDocListItem & { state: "archived" | "trashed" };
type TemplateItem = { id: string; name: string; description: string; category: string };
type SearchHit = { id: string; title: string; folder_name: string | null; snippet: string | null; updated_at: string };
type Space = { id: string; name: string; icon: string | null };

const UNFILED = "__unfiled__";
const fmtDay = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
// Row-level controls inside a clickable row: keep their clicks (and their dialogs',
// which bubble through React portals) from opening the document.
const stop = { onClick: (e: React.MouseEvent) => e.stopPropagation(), onKeyDown: (e: React.KeyboardEvent) => e.stopPropagation() };

export function WorkspaceHome({ mine, shared, folders, templates, hiddenTemplateIds = [], favoriteTemplateIds = [], archived = [], workspaces = [], currentWorkspaceId }: { mine: WorkspaceDocListItem[]; shared: WorkspaceDocListItem[]; folders: WorkspaceFolder[]; templates: TemplateItem[]; hiddenTemplateIds?: string[]; favoriteTemplateIds?: string[]; archived?: ArchivedItem[]; workspaces?: Space[]; currentWorkspaceId?: string }) {
  const router = useRouter();
  const actionToken = useDashboardActionToken();
  const [newSpaceOpen, setNewSpaceOpen] = useState(false);
  const currentSpace = workspaces.find((w) => w.id === currentWorkspaceId);
  const hiddenSet = useMemo(() => new Set(hiddenTemplateIds), [hiddenTemplateIds]);
  const favTemplateSet = useMemo(() => new Set(favoriteTemplateIds), [favoriteTemplateIds]);
  // Favorites sort to the front; hidden ones drop out of the main grid.
  const visibleTemplates = useMemo(() => {
    const shown = templates.filter((t) => !hiddenSet.has(t.id)).map((t) => ({ ...t, is_favorite: favTemplateSet.has(t.id) }));
    return shown.sort((a, b) => (a.is_favorite === b.is_favorite ? 0 : a.is_favorite ? -1 : 1));
  }, [templates, hiddenSet, favTemplateSet]);
  const hiddenTemplates = useMemo(() => templates.filter((t) => hiddenSet.has(t.id)), [templates, hiddenSet]);
  const [tab, setTab] = useState<Tab>("documents");
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function call(url: string, body: Record<string, unknown>, method: "POST" | "PATCH" | "DELETE" = "POST") {
    const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actionToken, ...body }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Action failed.");
    return data;
  }
  async function post(url: string, body: Record<string, unknown>, method: "POST" | "PATCH" | "DELETE" = "POST") {
    setBusy(true);
    setError(null);
    try {
      return await call(url, body, method);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function newDocument() {
    const data = await post("/api/workspace/documents", { scope: "personal", folderId: null, workspaceId: currentWorkspaceId });
    if (data?.id) router.push(`/dashboard/workspace/${data.id}`);
  }
  async function newFromTemplate(templateId: string) {
    const data = await post("/api/workspace/documents", { scope: "personal", templateId, workspaceId: currentWorkspaceId });
    if (data?.id) router.push(`/dashboard/workspace/${data.id}`);
  }
  async function createWorkspace(name: string) {
    const data = await post("/api/workspace/spaces", { name });
    setNewSpaceOpen(false);
    if (data?.workspace?.id) router.push(`/dashboard/workspace?ws=${data.workspace.id}`); else router.refresh();
  }
  async function deleteTemplate(id: string) { await post("/api/workspace/templates", { templateId: id }); router.refresh(); }
  async function restoreTemplate(id: string) { await post("/api/workspace/templates", { templateId: id }, "DELETE"); router.refresh(); }
  async function favoriteTemplate(id: string, on: boolean) { await post("/api/workspace/templates", { templateId: id, favorite: on }, "PATCH"); router.refresh(); }

  return (
    <div className="space-y-4">
      {workspaces.length ? (
        <div className="flex flex-wrap items-center gap-2 border-b pb-3">
          <DropdownMenu>
            <DropdownMenuTrigger className="inline-flex items-center gap-2 rounded-md border bg-card px-3 py-1.5 text-sm font-semibold transition-colors hover:bg-accent focus:outline-none">
              <LayoutDashboard className="h-4 w-4 text-primary" /> {currentSpace?.name ?? "Workspace"} <ChevronDown className="h-3.5 w-3.5 opacity-60" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-56">
              <DropdownMenuLabel>Workspaces</DropdownMenuLabel>
              {workspaces.map((w) => (
                <DropdownMenuItem key={w.id} onSelect={() => router.push(`/dashboard/workspace?ws=${w.id}`)}>
                  <LayoutDashboard className={cn("h-4 w-4", w.id === currentWorkspaceId ? "text-primary" : "text-muted-foreground")} /> {w.name}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setNewSpaceOpen(true)}><Plus className="h-4 w-4" /> New workspace</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button variant="outline" size="sm" onClick={() => setNewSpaceOpen(true)}><Plus className="mr-1.5 h-4 w-4" /> New Workspace</Button>
        </div>
      ) : null}

      <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)}>
        <TabsList>
          <TabsTrigger value="documents"><FileText className="mr-1.5 h-4 w-4" /> Documents</TabsTrigger>
          <TabsTrigger value="templates"><LayoutTemplate className="mr-1.5 h-4 w-4" /> Templates</TabsTrigger>
          <TabsTrigger value="archived"><Archive className="mr-1.5 h-4 w-4" /> Archived{archived.length ? ` (${archived.length})` : ""}</TabsTrigger>
        </TabsList>
      </Tabs>

      {error && <p className="text-sm text-destructive">{error}</p>}

      {tab === "documents" ? (
        <DocumentsView
          mine={mine}
          shared={shared}
          folders={folders}
          archivedCount={archived.length}
          call={call}
          post={post}
          busy={busy}
          onNew={newDocument}
          onNewFolder={() => setNewFolderOpen(true)}
        />
      ) : tab === "templates" ? (
        <TemplatesGallery templates={visibleTemplates} hidden={hiddenTemplates} onUse={newFromTemplate} onDelete={deleteTemplate} onRestore={restoreTemplate} onFavorite={favoriteTemplate} busy={busy} />
      ) : (
        <ArchivedView archived={archived} call={call} />
      )}

      <NewFolderDialog open={newFolderOpen} onOpenChange={setNewFolderOpen} defaultScope="personal" onCreate={async (name, scope) => { await post("/api/workspace/folders", { name, scope, workspaceId: currentWorkspaceId }); setNewFolderOpen(false); router.refresh(); }} busy={busy} />
      <NewWorkspaceDialog open={newSpaceOpen} onOpenChange={setNewSpaceOpen} onCreate={createWorkspace} busy={busy} />
    </div>
  );
}

type Caller = (url: string, body: Record<string, unknown>, method?: "POST" | "PATCH" | "DELETE") => Promise<unknown>;

function DocumentsView({ mine, shared, folders, archivedCount, call, post, busy, onNew, onNewFolder }: {
  mine: WorkspaceDocListItem[];
  shared: WorkspaceDocListItem[];
  folders: WorkspaceFolder[];
  archivedCount: number;
  call: Caller;
  post: Caller;
  busy: boolean;
  onNew: () => void;
  onNewFolder: () => void;
}) {
  const router = useRouter();
  const refresh = () => router.refresh();
  const [deleting, setDeleting] = useState<WorkspaceDocListItem[]>([]);
  const [deletingBusy, setDeletingBusy] = useState(false);
  // Full-text hits from the server: the search box also matches words inside documents.
  const [hits, setHits] = useState<{ q: string; byId: Map<string, string | null> }>({ q: "", byId: new Map() });

  const mineIds = useMemo(() => new Set(mine.map((d) => d.id)), [mine]);
  const docs = useMemo(() => {
    const seen = new Set<string>();
    return [...mine, ...shared].filter((d) => (seen.has(d.id) ? false : (seen.add(d.id), true)));
  }, [mine, shared]);
  const owners = useMemo(() => Array.from(new Set(docs.map((d) => d.owner_name).filter(Boolean) as string[])).sort((a, b) => a.localeCompare(b)), [docs]);

  const onQueryChange = useCallback(async (q: string) => {
    if (!q) return setHits({ q: "", byId: new Map() });
    try {
      const res = await fetch(`/api/workspace/search?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      const results: SearchHit[] = res.ok ? data.results ?? [] : [];
      setHits({ q, byId: new Map(results.map((h) => [h.id, h.snippet])) });
    } catch {
      setHits({ q, byId: new Map() });
    }
  }, []);

  const folderLabel = (d: WorkspaceDocListItem) => d.folder_name ?? "Unfiled";
  const open = (d: WorkspaceDocListItem) => router.push(`/dashboard/workspace/${d.id}`);

  async function bulk(list: WorkspaceDocListItem[], fn: (d: WorkspaceDocListItem) => Promise<unknown>, done: string) {
    for (const d of list) await fn(d);
    refresh();
    return done;
  }

  async function confirmDelete() {
    setDeletingBusy(true);
    try {
      for (const d of deleting) await call(`/api/workspace/documents/${d.id}`, {}, "DELETE");
      setDeleting([]);
    } finally {
      setDeletingBusy(false);
      refresh();
    }
  }

  const columns: DataColumn<WorkspaceDocListItem>[] = [
    {
      id: "title", label: "Title", required: true, width: 300, sort: (d) => d.title.toLowerCase(),
      cell: (d) => (
        <span className="inline-flex min-w-0 items-center gap-2">
          <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span className="truncate font-medium">{d.title}</span>
          {d.is_favorite ? <Star className="h-3.5 w-3.5 shrink-0 fill-current text-amber-500" aria-label="Favorite" /> : null}
        </span>
      ),
    },
    { id: "folder", label: "Folder", width: 170, sort: folderLabel, cell: (d) => <span className="text-muted-foreground">{folderLabel(d)}</span> },
    { id: "owner", label: "Owner", width: 170, sort: (d) => d.owner_name, cell: (d) => d.owner_name ?? "—" },
    { id: "scope", label: "Access", width: 110, sort: (d) => d.scope, cell: (d) => (d.scope === "shared" ? "Shared" : "Personal") },
    { id: "updated", label: "Updated", width: 130, sort: (d) => d.updated_at, exportValue: (d) => d.updated_at, cell: (d) => <span className="tabular-nums text-muted-foreground">{fmtDay(d.updated_at)}</span> },
    { id: "updated_by", label: "Updated by", width: 160, defaultHidden: true, sort: (d) => d.updated_by_name, cell: (d) => d.updated_by_name ?? "—" },
    { id: "description", label: "Description", width: 280, defaultHidden: true, sort: (d) => d.description, cell: (d) => <span className="text-muted-foreground">{d.description || "—"}</span> },
    { id: "actions", label: "Actions", width: 190, cell: (d) => <div {...stop}><DocActions doc={d} onAction={post} refresh={refresh} /></div> },
  ];

  return (
    <>
      <DataView<WorkspaceDocListItem>
        storageKey="workspace-documents"
        exportName="sig-documents"
        noun={["document", "documents"]}
        defaultView="cards"
        items={docs}
        getId={(d) => d.id}
        title={(d) => d.title}
        subtitle={(d) => (hits.byId.get(d.id) ? hits.byId.get(d.id) : [folderLabel(d), d.owner_name].filter(Boolean).join(" · "))}
        media={() => <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />}
        badge={(d) => (d.is_favorite ? <Star className="h-3.5 w-3.5 shrink-0 fill-current text-amber-500" aria-label="Favorite" /> : null)}
        meta={(d) => (
          <span {...stop} className="flex items-center justify-between gap-2">
            <span className="tabular-nums">{fmtDay(d.updated_at)}</span>
            <DocActions doc={d} onAction={post} refresh={refresh} />
          </span>
        )}
        columns={columns}
        searchText={(d) => [d.title, d.description, d.folder_name, d.owner_name, hits.byId.has(d.id) ? hits.q : ""].join(" ")}
        onQueryChange={onQueryChange}
        stats={[
          { label: "Documents", value: docs.length, icon: Files, hint: `${mine.length} yours` },
          { label: "Shared with team", value: docs.filter((d) => d.scope === "shared").length, icon: Users },
          { label: "Favorites", value: docs.filter((d) => d.is_favorite).length, icon: Star },
          { label: "Archived", value: archivedCount, icon: Archive },
        ]}
        filters={[
          { id: "all", label: "All", test: () => true },
          { id: "mine", label: "My documents", test: (d) => mineIds.has(d.id) },
          { id: "shared", label: "Shared", test: (d) => d.scope === "shared" },
          { id: "favorites", label: "Favorites", test: (d) => d.is_favorite },
        ]}
        selectFilters={[
          { id: "folder", label: "Folder", options: [...folders.map((f) => ({ value: f.id, label: f.name })), { value: UNFILED, label: "Unfiled" }], get: (d) => d.folder_id ?? UNFILED },
          { id: "owner", label: "Owner", options: owners.map((o) => ({ value: o, label: o })), get: (d) => d.owner_name },
          { id: "access", label: "Access", options: [{ value: "personal", label: "Personal" }, { value: "shared", label: "Shared" }], get: (d) => d.scope },
        ]}
        board={{
          lanes: [{ id: UNFILED, label: "Unfiled" }, ...folders.map((f) => ({ id: f.id, label: f.name }))],
          get: (d) => (d.folder_id && folders.some((f) => f.id === d.folder_id) ? d.folder_id : UNFILED),
          onMove: async (d, lane) => {
            await call(`/api/workspace/documents/${d.id}`, { folderId: lane === UNFILED ? null : lane }, "PATCH");
            refresh();
          },
        }}
        date={(d) => d.updated_at}
        onOpen={open}
        add={{ label: "New document", onClick: onNew }}
        toolbar={
          <Button variant="outline" size="sm" className="h-9" onClick={onNewFolder} disabled={busy}>
            <FolderPlus className="h-3.5 w-3.5" /> <span className="hidden sm:inline">New folder</span>
          </Button>
        }
        actions={[
          { label: "Open", icon: ArrowUpRight, single: true, run: (sel) => open(sel[0]) },
          { label: "Favorite", icon: Star, show: (sel) => sel.some((d) => !d.is_favorite), run: (sel) => bulk(sel.filter((d) => !d.is_favorite), (d) => call(`/api/workspace/documents/${d.id}/favorite`, { favorite: true }), "Added to favorites.") },
          { label: "Unfavorite", icon: StarOff, show: (sel) => sel.some((d) => d.is_favorite), run: (sel) => bulk(sel.filter((d) => d.is_favorite), (d) => call(`/api/workspace/documents/${d.id}/favorite`, { favorite: false }), "Removed from favorites.") },
          { label: "Archive", icon: Archive, run: (sel) => bulk(sel, (d) => call(`/api/workspace/documents/${d.id}`, { status: "archived" }, "PATCH"), `${sel.length} archived.`) },
          { label: "Delete", icon: Trash2, destructive: true, run: (sel) => { setDeleting(sel); } },
        ]}
        empty="No documents yet. Create one to get started."
      />

      <Dialog open={deleting.length > 0} onOpenChange={(v) => { if (!v && !deletingBusy) setDeleting([]); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{deleting.length > 1 ? `Delete ${deleting.length} documents?` : "Delete document?"}</DialogTitle>
            <DialogDescription>
              {deleting.length === 1 ? `“${deleting[0].title}”` : `${deleting.length} documents`} will move to the trash. You can restore them from Archived.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting([])} disabled={deletingBusy}>Cancel</Button>
            <Button variant="destructive" onClick={() => void confirmDelete()} disabled={deletingBusy}>{deletingBusy ? "Deleting…" : "Delete"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function ArchivedView({ archived, call }: { archived: ArchivedItem[]; call: Caller }) {
  const router = useRouter();
  const [purging, setPurging] = useState<ArchivedItem[]>([]);
  const [busy, setBusy] = useState(false);

  async function restore(list: ArchivedItem[]) {
    for (const d of list) await call(`/api/workspace/documents/${d.id}`, { restore: true }, "PATCH");
    router.refresh();
    return `${list.length} restored.`;
  }
  async function purge() {
    setBusy(true);
    try {
      for (const d of purging) await call(`/api/workspace/documents/${d.id}`, { purge: true }, "DELETE");
      setPurging([]);
    } finally {
      setBusy(false);
      router.refresh();
    }
  }

  const stateBadge = (d: ArchivedItem) => (
    <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium", d.state === "trashed" ? "bg-destructive/10 text-destructive" : "bg-muted text-muted-foreground")}>
      {d.state === "trashed" ? "Trashed" : "Archived"}
    </span>
  );
  const columns: DataColumn<ArchivedItem>[] = [
    { id: "title", label: "Title", required: true, width: 300, sort: (d) => d.title.toLowerCase(), cell: (d) => <span className="truncate font-medium">{d.title}</span> },
    { id: "state", label: "State", width: 120, sort: (d) => d.state, exportValue: (d) => (d.state === "trashed" ? "Trashed" : "Archived"), cell: stateBadge },
    { id: "folder", label: "Folder", width: 170, sort: (d) => d.folder_name ?? "Unfiled", cell: (d) => <span className="text-muted-foreground">{d.folder_name ?? "Unfiled"}</span> },
    { id: "owner", label: "Owner", width: 170, sort: (d) => d.owner_name, cell: (d) => d.owner_name ?? "—" },
    { id: "updated", label: "Updated", width: 130, sort: (d) => d.updated_at, exportValue: (d) => d.updated_at, cell: (d) => <span className="tabular-nums text-muted-foreground">{fmtDay(d.updated_at)}</span> },
  ];

  return (
    <>
      <DataView<ArchivedItem>
        storageKey="workspace-archived"
        exportName="sig-archived-documents"
        noun={["document", "documents"]}
        defaultView="list"
        items={archived}
        getId={(d) => d.id}
        title={(d) => d.title}
        subtitle={(d) => [d.owner_name, d.folder_name, fmtDay(d.updated_at)].filter(Boolean).join(" · ")}
        media={() => <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />}
        badge={stateBadge}
        columns={columns}
        searchText={(d) => [d.title, d.folder_name, d.owner_name].join(" ")}
        stats={[
          { label: "Archived", value: archived.filter((d) => d.state === "archived").length, icon: Archive },
          { label: "In the trash", value: archived.filter((d) => d.state === "trashed").length, icon: Trash2 },
        ]}
        filters={[
          { id: "all", label: "All", test: () => true },
          { id: "archived", label: "Archived", test: (d) => d.state === "archived" },
          { id: "trashed", label: "Trash", test: (d) => d.state === "trashed" },
        ]}
        date={(d) => d.updated_at}
        actions={[
          { label: "Restore", icon: ArchiveRestore, run: (sel) => restore(sel) },
          { label: "Delete permanently", icon: Trash2, destructive: true, run: (sel) => { setPurging(sel); } },
        ]}
        empty="Nothing archived or in the trash. Archived and deleted documents show up here so you can restore them."
      />
      <Dialog open={purging.length > 0} onOpenChange={(v) => { if (!v && !busy) setPurging([]); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete permanently?</DialogTitle>
            <DialogDescription>
              {purging.length === 1 ? `“${purging[0].title}”` : `${purging.length} documents`} will be permanently removed. This can&apos;t be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPurging([])} disabled={busy}>Cancel</Button>
            <Button variant="destructive" onClick={() => void purge()} disabled={busy}>{busy ? "Deleting…" : "Delete permanently"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function TemplatesGallery({ templates, hidden, onUse, onDelete, onRestore, onFavorite, busy }: { templates: (TemplateItem & { is_favorite?: boolean })[]; hidden: TemplateItem[]; onUse: (id: string) => void; onDelete: (id: string) => void; onRestore: (id: string) => void; onFavorite: (id: string, on: boolean) => void; busy: boolean }) {
  const [showHidden, setShowHidden] = useState(false);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const previewTemplate = templates.find((t) => t.id === previewId);
  return (
    <div className="space-y-3">
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {templates.map((t) => (
          <Card key={t.id} className="flex flex-col">
            <CardContent className="flex flex-1 flex-col gap-2 p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2"><LayoutTemplate className="h-4 w-4 text-primary" /><p className="font-medium">{t.name}</p></div>
                <button type="button" onClick={() => onFavorite(t.id, !t.is_favorite)} disabled={busy} title={t.is_favorite ? "Unfavorite" : "Favorite"} aria-label={t.is_favorite ? `Unfavorite ${t.name}` : `Favorite ${t.name}`} className={cn("shrink-0 rounded p-1 transition-colors hover:bg-accent disabled:opacity-50", t.is_favorite ? "text-amber-500" : "text-muted-foreground hover:text-foreground")}><Star className={cn("h-4 w-4", t.is_favorite && "fill-current")} /></button>
              </div>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">{t.category}</p>
              <p className="flex-1 text-sm text-muted-foreground">{t.description}</p>
              <div className="mt-1 flex items-center gap-2">
                <Button size="sm" variant="outline" onClick={() => onUse(t.id)} disabled={busy}><Plus className="mr-2 h-4 w-4" /> Use template</Button>
                <Button size="sm" variant="ghost" onClick={() => setPreviewId(t.id)}><Eye className="mr-1.5 h-4 w-4" /> View</Button>
                <button type="button" onClick={() => onDelete(t.id)} disabled={busy} title="Delete template" aria-label={`Delete ${t.name}`} className="ml-auto rounded p-1.5 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"><Trash2 className="h-4 w-4" /></button>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Dialog open={!!previewId} onOpenChange={(v) => { if (!v) setPreviewId(null); }}>
        <DialogContent className="max-h-[85vh] gap-3 overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><LayoutTemplate className="h-4 w-4 text-primary" /> {previewTemplate?.name}</DialogTitle>
            <DialogDescription>{previewTemplate?.category} · {previewTemplate?.description} — preview only; nothing is created until you use it.</DialogDescription>
          </DialogHeader>
          {previewId ? <WorkspaceReadOnlyPreview value={getTemplateContent(previewId) ?? []} /> : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPreviewId(null)}>Close</Button>
            <Button onClick={() => { const id = previewId; setPreviewId(null); if (id) onUse(id); }} disabled={busy}><Plus className="mr-2 h-4 w-4" /> Use this template</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {hidden.length ? (
        <div className="pt-1">
          <button type="button" onClick={() => setShowHidden((s) => !s)} className="text-xs text-muted-foreground hover:text-foreground">{showHidden ? "Hide" : "Show"} deleted templates ({hidden.length})</button>
          {showHidden ? (
            <div className="mt-2 divide-y rounded-md border">
              {hidden.map((t) => (
                <div key={t.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                  <span className="truncate text-muted-foreground">{t.name} <span className="text-xs">· {t.category}</span></span>
                  <button type="button" onClick={() => onRestore(t.id)} disabled={busy} className="shrink-0 rounded px-2 py-0.5 text-xs font-medium text-primary hover:underline disabled:opacity-50">Restore</button>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function DocActions({ doc, onAction, refresh }: { doc: WorkspaceDocListItem; onAction: any; refresh: () => void }) {
  const [renameOpen, setRenameOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [title, setTitle] = useState(doc.title);

  return (
    <div className="flex items-center gap-0.5">
      <button type="button" title="Favorite" onClick={async () => { await onAction(`/api/workspace/documents/${doc.id}/favorite`, { favorite: !doc.is_favorite }); refresh(); }} className={cn("rounded p-1.5 transition-colors hover:bg-accent", doc.is_favorite ? "text-amber-500" : "text-muted-foreground hover:text-foreground")}>
        <Star className={cn("h-4 w-4", doc.is_favorite && "fill-current")} />
      </button>
      <ShareControl documentId={doc.id} scope={doc.scope} onChanged={refresh} />
      <button type="button" title="Rename" onClick={() => setRenameOpen(true)} className="rounded p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"><Pencil className="h-4 w-4" /></button>
      <button type="button" title="Archive" onClick={async () => { await onAction(`/api/workspace/documents/${doc.id}`, { status: "archived" }, "PATCH"); refresh(); }} className="rounded p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"><Archive className="h-4 w-4" /></button>
      <button type="button" title="Delete" onClick={() => setConfirmDelete(true)} className="rounded p-1.5 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"><Trash2 className="h-4 w-4" /></button>

      <Dialog open={renameOpen} onOpenChange={setRenameOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Rename document</DialogTitle></DialogHeader>
          <div className="space-y-1.5"><Label>Title</Label><Input value={title} onChange={(e) => setTitle(e.target.value)} /></div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRenameOpen(false)}>Cancel</Button>
            <Button onClick={async () => { await onAction(`/api/workspace/documents/${doc.id}`, { title }, "PATCH"); setRenameOpen(false); refresh(); }} disabled={!title.trim()}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent>
          <DialogHeader><DialogTitle>Delete document?</DialogTitle><DialogDescription>“{doc.title}” will be removed. This can&apos;t be undone.</DialogDescription></DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmDelete(false)}>Cancel</Button>
            <Button variant="destructive" onClick={async () => { await onAction(`/api/workspace/documents/${doc.id}`, {}, "DELETE"); setConfirmDelete(false); refresh(); }}>Delete</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function NewWorkspaceDialog({ open, onOpenChange, onCreate, busy }: { open: boolean; onOpenChange: (v: boolean) => void; onCreate: (name: string) => void; busy: boolean }) {
  const [name, setName] = useState("");
  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) setName(""); onOpenChange(v); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>New workspace</DialogTitle><DialogDescription>A workspace is a top-level space with its own folders and documents.</DialogDescription></DialogHeader>
        <div className="space-y-1.5"><Label>Name</Label><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Marketing, Board, Personal" autoFocus /></div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={() => onCreate(name)} disabled={busy || !name.trim()}>Create workspace</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function NewFolderDialog({ open, onOpenChange, defaultScope, onCreate, busy }: { open: boolean; onOpenChange: (v: boolean) => void; defaultScope: "personal" | "shared"; onCreate: (name: string, scope: "personal" | "shared") => void; busy: boolean }) {
  const [name, setName] = useState("");
  const [scope, setScope] = useState<"personal" | "shared">(defaultScope);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>New folder</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5"><Label>Name</Label><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Folder name" /></div>
          <div className="space-y-1.5"><Label>Scope</Label>
            <Select value={scope} onValueChange={(v) => setScope(v as "personal" | "shared")}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="personal">Personal</SelectItem><SelectItem value="shared">Shared</SelectItem></SelectContent>
            </Select>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={() => onCreate(name, scope)} disabled={busy || !name.trim()}>Create</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
