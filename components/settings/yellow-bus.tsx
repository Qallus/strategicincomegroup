"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Archive, ArchiveRestore, Bot, BriefcaseBusiness, Check, Cloud, Code2, Copy, Database, ExternalLink, Eye, EyeOff, KeyRound,
  Lock, Megaphone, MessageSquare, Pencil, Plug, Server, ShieldCheck, Trash2, TrendingUp, Wrench, type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DataView, type DataColumn } from "@/components/dashboard/collection";
import { useDashboardActionToken } from "@/components/layout/dashboard-action-token";
import { cn } from "@/lib/utils";
import type { YellowBusInput, YellowBusItem, YellowBusList } from "@/lib/yellow-bus/types";

// Admin Settings → Yellow Bus: every tool SIG runs on, why, where to log in and the login.
// Everyone with Admin Settings sees the listings; only Super Admins reveal passwords and
// add / edit / archive / delete. Passwords never come down with the list.

const CATEGORY_ICONS: Record<string, LucideIcon> = {
  database: Database,
  hosting: Server,
  code: Code2,
  "microsoft 365": Cloud,
  crm: BriefcaseBusiness,
  communications: MessageSquare,
  data: TrendingUp,
  google: Megaphone,
  social: Megaphone,
  ai: Bot,
  "web app & website": Plug,
};
const iconFor = (c: string | null) => CATEGORY_ICONS[(c ?? "").toLowerCase()] ?? Wrench;
const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "");
const hostOf = (url: string | null) => {
  try {
    return url ? new URL(url).host : "";
  } catch {
    return url ?? "";
  }
};

export function YellowBus() {
  const token = useDashboardActionToken();
  const [data, setData] = useState<YellowBusList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<YellowBusItem | null>(null);
  const [editing, setEditing] = useState<YellowBusItem | "new" | null>(null);
  const [deleting, setDeleting] = useState<YellowBusItem[]>([]);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/yellow-bus", { headers: { "x-sig-action-token": token }, cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Couldn't load Yellow Bus.");
      setData(json);
      setOpen((cur) => (cur ? (json.items as YellowBusItem[]).find((i) => i.id === cur.id) ?? null : null));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load Yellow Bus.");
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const post = useCallback(
    async <T,>(action: string, body: Record<string, unknown>): Promise<T> => {
      const res = await fetch("/api/admin/yellow-bus", {
        method: "POST",
        headers: { "content-type": "application/json", "x-sig-action-token": token },
        body: JSON.stringify({ action, actionToken: token, ...body }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "That didn't work.");
      return json as T;
    },
    [token],
  );

  if (error && !data) return <p className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>;
  if (!data) return <p className="text-sm text-muted-foreground">Loading Yellow Bus…</p>;

  const items = data.items;
  const canManage = data.canManage;
  const active = items.filter((i) => !i.archived_at);
  const categories = Array.from(new Set(items.map((i) => i.category).filter(Boolean) as string[])).sort();

  const columns: DataColumn<YellowBusItem>[] = [
    {
      id: "name", label: "Tool", required: true, width: 260, sort: (i) => i.name.toLowerCase(), exportValue: (i) => i.name,
      cell: (i) => {
        const Icon = iconFor(i.category);
        return (
          <span className="inline-flex min-w-0 items-center gap-2">
            <Icon className="h-4 w-4 shrink-0 text-primary" />
            <span className={cn("truncate font-medium", i.archived_at && "text-muted-foreground line-through")}>{i.name}</span>
          </span>
        );
      },
    },
    { id: "category", label: "Category", width: 150, sort: (i) => i.category, cell: (i) => <span className="text-muted-foreground">{i.category ?? "—"}</span> },
    { id: "username", label: "Username", width: 230, sort: (i) => i.username, cell: (i) => i.username ?? <span className="text-muted-foreground">—</span> },
    { id: "login", label: "Login page", width: 210, sort: (i) => hostOf(i.login_url), exportValue: (i) => i.login_url, cell: (i) => <span className="text-muted-foreground">{hostOf(i.login_url) || "—"}</span> },
    { id: "password", label: "Password", width: 110, sort: (i) => (i.has_password ? 1 : 0), exportValue: (i) => (i.has_password ? "Saved" : ""), cell: (i) => (i.has_password ? <span className="inline-flex items-center gap-1 text-xs"><Lock className="h-3 w-3" /> Saved</span> : <span className="text-muted-foreground">—</span>) },
    { id: "two_factor", label: "2FA", width: 150, sort: (i) => i.two_factor, cell: (i) => i.two_factor ?? <span className="text-muted-foreground">—</span> },
    { id: "mcp", label: "MCP connector", width: 220, defaultHidden: true, sort: (i) => i.mcp_connector, cell: (i) => <span className="text-muted-foreground">{i.mcp_connector ?? "—"}</span> },
    { id: "updated", label: "Updated", width: 160, defaultHidden: true, sort: (i) => i.updated_at, exportValue: (i) => i.updated_at, cell: (i) => <span className="text-muted-foreground">{fmt(i.updated_at)}</span> },
  ];

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-amber-300/60 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-400/30 dark:bg-amber-400/10 dark:text-amber-100">
        <p className="font-semibold">If the person who set these up is unavailable, everything SIG runs on is listed here.</p>
        <p className="mt-0.5 text-amber-900/80 dark:text-amber-100/80">
          Passwords are encrypted and only Super Admins can reveal them. Every reveal is logged.
        </p>
      </div>

      {error ? <p className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p> : null}

      <DataView<YellowBusItem>
        storageKey="yellow-bus"
        exportName="sig-yellow-bus"
        noun={["tool", "tools"]}
        defaultView="list"
        views={["list", "table", "cards"]}
        items={items}
        getId={(i) => i.id}
        title={(i) => i.name}
        subtitle={(i) => [i.category, i.username].filter(Boolean).join(" · ")}
        media={(i) => {
          const Icon = iconFor(i.category);
          return (
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border bg-primary/5 text-primary">
              <Icon className="h-4 w-4" />
            </span>
          );
        }}
        badge={(i) => (i.archived_at ? <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">Archived</span> : null)}
        meta={(i) => (
          <span className="flex items-center gap-2">
            {i.has_password ? <Lock className="h-3 w-3" aria-label="Password saved" /> : null}
            {i.two_factor ? <ShieldCheck className="h-3 w-3" aria-label="2FA" /> : null}
            <span>{hostOf(i.login_url)}</span>
          </span>
        )}
        columns={columns}
        searchText={(i) => [i.name, i.category, i.description, i.username, i.login_url, i.two_factor, i.notes].join(" ")}
        stats={[
          { label: "Tools", value: active.length, icon: Wrench, hint: `${items.length - active.length} archived` },
          { label: "With login page", value: active.filter((i) => i.login_url).length, icon: ExternalLink },
          { label: "Password saved", value: active.filter((i) => i.has_password).length, icon: KeyRound },
          { label: "Using 2FA", value: active.filter((i) => i.two_factor).length, icon: ShieldCheck },
        ]}
        filters={[
          { id: "active", label: "Active", test: (i) => !i.archived_at },
          { id: "archived", label: "Archived", test: (i) => Boolean(i.archived_at) },
          { id: "all", label: "All", test: () => true },
        ]}
        selectFilters={[{ id: "category", label: "Category", options: categories.map((c) => ({ value: c, label: c })), get: (i) => i.category }]}
        onOpen={setOpen}
        add={canManage ? { label: "Add tool", onClick: () => setEditing("new") } : undefined}
        actions={[
          { label: "Open login page", icon: ExternalLink, single: true, show: (sel) => Boolean(sel[0]?.login_url), run: (sel) => { window.open(sel[0].login_url!, "_blank", "noopener"); } },
          ...(canManage
            ? [
                { label: "Edit", icon: Pencil, single: true, run: (sel: YellowBusItem[]) => { setEditing(sel[0]); } },
                {
                  label: "Archive", icon: Archive, show: (sel: YellowBusItem[]) => sel.some((i) => !i.archived_at),
                  run: async (sel: YellowBusItem[]) => { await post("archive", { ids: sel.filter((i) => !i.archived_at).map((i) => i.id) }); await load(); return "Archived."; },
                },
                {
                  label: "Restore", icon: ArchiveRestore, show: (sel: YellowBusItem[]) => sel.some((i) => i.archived_at),
                  run: async (sel: YellowBusItem[]) => { await post("restore", { ids: sel.filter((i) => i.archived_at).map((i) => i.id) }); await load(); return "Restored."; },
                },
                { label: "Delete", icon: Trash2, destructive: true, run: (sel: YellowBusItem[]) => { setDeleting(sel); } },
              ]
            : []),
        ]}
        empty="No tools listed yet."
      />

      <ToolModal
        item={open}
        canManage={canManage}
        onClose={() => setOpen(null)}
        reveal={(id) => post<{ password: string }>("reveal", { id }).then((r) => r.password)}
        onRevealed={() => void load()}
        onEdit={(i) => { setOpen(null); setEditing(i); }}
        onArchive={async (i) => { await post(i.archived_at ? "restore" : "archive", { ids: [i.id] }); await load(); }}
        onDelete={(i) => { setOpen(null); setDeleting([i]); }}
      />

      <ToolForm
        item={editing}
        onClose={() => setEditing(null)}
        onSave={async (input) => {
          await post("save", { item: input });
          await load();
        }}
      />

      <ConfirmDelete
        items={deleting}
        onClose={() => setDeleting([])}
        onConfirm={async () => {
          await post("delete", { ids: deleting.map((i) => i.id) });
          await load();
        }}
      />
    </div>
  );
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      className="h-8 px-2"
      aria-label={`Copy ${label}`}
      onClick={async () => {
        await navigator.clipboard.writeText(value).catch(() => undefined);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
    </Button>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 border-t py-3 sm:grid-cols-[130px_1fr] sm:items-center sm:gap-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
      <div className="flex min-w-0 items-center gap-1 text-sm">{children}</div>
    </div>
  );
}

function ToolModal({ item, canManage, onClose, reveal, onRevealed, onEdit, onArchive, onDelete }: {
  item: YellowBusItem | null;
  canManage: boolean;
  onClose: () => void;
  reveal: (id: string) => Promise<string>;
  onRevealed: () => void;
  onEdit: (i: YellowBusItem) => void;
  onArchive: (i: YellowBusItem) => Promise<void>;
  onDelete: (i: YellowBusItem) => void;
}) {
  const [password, setPassword] = useState<string | null>(null);
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Forget a revealed password as soon as the modal closes or switches tools.
  useEffect(() => {
    setPassword(null);
    setShown(false);
    setError(null);
  }, [item?.id]);

  async function ensurePassword() {
    if (!item) return null;
    if (password) return password;
    setBusy(true);
    setError(null);
    try {
      const p = await reveal(item.id);
      setPassword(p);
      onRevealed();
      return p;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't reveal the password.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  const Icon = iconFor(item?.category ?? null);
  return (
    <Dialog open={Boolean(item)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] w-[calc(100%-1.5rem)] max-w-xl overflow-y-auto">
        {item ? (
          <>
            <DialogHeader className="text-left">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border bg-primary/5 text-primary"><Icon className="h-5 w-5" /></span>
                <div className="min-w-0">
                  <DialogTitle className="truncate">{item.name}</DialogTitle>
                  <DialogDescription>{item.category ?? "Tool"}{item.archived_at ? " · Archived" : ""}</DialogDescription>
                </div>
              </div>
            </DialogHeader>

            {item.description ? <p className="text-sm leading-relaxed text-muted-foreground">{item.description}</p> : null}

            {item.login_url ? (
              <Button asChild className="w-fit">
                <a href={item.login_url} target="_blank" rel="noreferrer">
                  <ExternalLink className="h-4 w-4" /> Open login page
                </a>
              </Button>
            ) : null}

            <div>
              <Row label="Login URL">
                {item.login_url ? (
                  <>
                    <a href={item.login_url} target="_blank" rel="noreferrer" className="min-w-0 truncate text-primary hover:underline">{item.login_url}</a>
                    <CopyButton value={item.login_url} label="login URL" />
                  </>
                ) : <span className="text-muted-foreground">Not added</span>}
              </Row>
              <Row label="Username">
                {item.username ? (
                  <>
                    <span className="min-w-0 truncate font-mono text-[13px]">{item.username}</span>
                    <CopyButton value={item.username} label="username" />
                  </>
                ) : <span className="text-muted-foreground">Not added</span>}
              </Row>
              <Row label="Password">
                {!item.has_password ? (
                  <span className="text-muted-foreground">Not saved</span>
                ) : canManage ? (
                  <>
                    <span className="min-w-0 truncate font-mono text-[13px]">{shown && password ? password : "••••••••••"}</span>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-8 px-2"
                      disabled={busy}
                      aria-label={shown ? "Hide password" : "Show password"}
                      onClick={async () => {
                        if (shown) return setShown(false);
                        if (await ensurePassword()) setShown(true);
                      }}
                    >
                      {shown ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      <span className="text-xs">{shown ? "Hide" : "Show"}</span>
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-8 px-2"
                      disabled={busy}
                      aria-label="Copy password"
                      onClick={async () => {
                        const p = await ensurePassword();
                        if (p) await navigator.clipboard.writeText(p).catch(() => undefined);
                      }}
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </Button>
                  </>
                ) : (
                  <span className="inline-flex items-center gap-1 text-muted-foreground"><Lock className="h-3.5 w-3.5" /> Saved. Only a Super Admin can reveal it.</span>
                )}
              </Row>
              <Row label="2FA">{item.two_factor ?? <span className="text-muted-foreground">None noted</span>}</Row>
              <Row label="MCP connector">
                {item.mcp_connector ? (
                  <>
                    <span className="min-w-0 truncate font-mono text-[13px]">{item.mcp_connector}</span>
                    <CopyButton value={item.mcp_connector} label="MCP connector" />
                  </>
                ) : <span className="text-muted-foreground">None</span>}
              </Row>
              {item.notes ? <Row label="Notes"><span className="whitespace-pre-wrap">{item.notes}</span></Row> : null}
            </div>

            {error ? <p className="text-sm text-destructive">{error}</p> : null}
            {canManage ? (
              <p className="text-xs text-muted-foreground">
                {item.last_reveal ? `Password last revealed by ${item.last_reveal.by ?? "someone"} on ${fmt(item.last_reveal.at)}. ` : ""}
                {item.updated_by_name ? `Last edited by ${item.updated_by_name} on ${fmt(item.updated_at)}.` : ""}
              </p>
            ) : null}

            {canManage ? (
              <DialogFooter className="gap-2 sm:justify-start">
                <Button variant="outline" size="sm" onClick={() => onEdit(item)}><Pencil className="h-3.5 w-3.5" /> Edit</Button>
                <Button variant="outline" size="sm" onClick={() => void onArchive(item)}>
                  {item.archived_at ? <ArchiveRestore className="h-3.5 w-3.5" /> : <Archive className="h-3.5 w-3.5" />} {item.archived_at ? "Restore" : "Archive"}
                </Button>
                <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={() => onDelete(item)}><Trash2 className="h-3.5 w-3.5" /> Delete</Button>
              </DialogFooter>
            ) : null}
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

const BLANK = { name: "", category: "", description: "", login_url: "", username: "", password: "", two_factor: "", mcp_connector: "", notes: "" };

function ToolForm({ item, onClose, onSave }: { item: YellowBusItem | "new" | null; onClose: () => void; onSave: (input: YellowBusInput) => Promise<void> }) {
  const [form, setForm] = useState(BLANK);
  const [clearPassword, setClearPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const existing = item && item !== "new" ? item : null;

  useEffect(() => {
    if (!item) return;
    setError(null);
    setClearPassword(false);
    setForm(
      existing
        ? {
            name: existing.name,
            category: existing.category ?? "",
            description: existing.description ?? "",
            login_url: existing.login_url ?? "",
            username: existing.username ?? "",
            password: "",
            two_factor: existing.two_factor ?? "",
            mcp_connector: existing.mcp_connector ?? "",
            notes: existing.notes ?? "",
          }
        : BLANK,
    );
  }, [item, existing]);

  const set = (k: keyof typeof BLANK) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await onSave({ id: existing?.id, ...form, clear_password: clearPassword && !form.password });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Save failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={Boolean(item)} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] w-[calc(100%-1.5rem)] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{existing ? `Edit ${existing.name}` : "Add a tool"}</DialogTitle>
          <DialogDescription>What it is, why SIG uses it, and how to log in.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5"><Label>Name</Label><Input value={form.name} onChange={set("name")} placeholder="e.g. Supabase" maxLength={120} autoFocus /></div>
          <div className="space-y-1.5"><Label>Category</Label><Input value={form.category} onChange={set("category")} placeholder="e.g. Database, Hosting, AI" maxLength={80} /></div>
          <div className="space-y-1.5 sm:col-span-2"><Label>What it is and why SIG uses it</Label><Textarea value={form.description} onChange={set("description")} rows={3} /></div>
          <div className="space-y-1.5 sm:col-span-2"><Label>Login URL</Label><Input value={form.login_url} onChange={set("login_url")} placeholder="https://" inputMode="url" /></div>
          <div className="space-y-1.5"><Label>Username</Label><Input value={form.username} onChange={set("username")} autoComplete="off" /></div>
          <div className="space-y-1.5">
            <Label>Password</Label>
            <Input
              type="password"
              value={form.password}
              onChange={set("password")}
              autoComplete="new-password"
              placeholder={existing?.has_password ? "Leave blank to keep the current password" : "Optional"}
              disabled={clearPassword}
            />
          </div>
          {existing?.has_password ? (
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <Switch checked={clearPassword} onCheckedChange={(v) => { setClearPassword(v); if (v) setForm((f) => ({ ...f, password: "" })); }} />
              Remove the saved password
            </label>
          ) : null}
          <div className="space-y-1.5"><Label>2FA</Label><Input value={form.two_factor} onChange={set("two_factor")} placeholder="e.g. MS Authenticator" /></div>
          <div className="space-y-1.5"><Label>MCP connector</Label><Input value={form.mcp_connector} onChange={set("mcp_connector")} placeholder="URL or note" /></div>
          <div className="space-y-1.5 sm:col-span-2"><Label>Notes</Label><Textarea value={form.notes} onChange={set("notes")} rows={2} placeholder="Recovery codes location, account owner, renewal date…" /></div>
        </div>
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        <DialogFooter className="gap-2">
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={() => void save()} disabled={busy || !form.name.trim()}>{busy ? "Saving…" : existing ? "Save changes" : "Add tool"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ConfirmDelete({ items, onClose, onConfirm }: { items: YellowBusItem[]; onClose: () => void; onConfirm: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog open={items.length > 0} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{items.length > 1 ? `Delete ${items.length} tools?` : `Delete “${items[0]?.name ?? ""}”?`}</DialogTitle>
          <DialogDescription>
            {items.length > 1 ? items.map((i) => i.name).join(", ") : "This listing"}, its saved password and its reveal history will be permanently deleted. To keep
            it out of the list without losing it, use Archive instead.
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
            {busy ? "Deleting…" : "Delete permanently"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
