"use client";

// Share one or more Media Studio files: send them to SIG staff as a dashboard message,
// copy all the links, start an email, or use the device's share sheet.

import * as React from "react";
import { Check, Copy, Loader2, Mail, Search, Send, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useDashboardActionToken } from "@/components/layout/dashboard-action-token";
import { cn } from "@/lib/utils";

export type ShareableAsset = { id: string; title: string; file_url?: string | null; embed_url?: string | null; duration_seconds?: number | null; asset_type?: string };
type Person = { id: string; name: string; email: string };

const linkOf = (a: ShareableAsset) => a.file_url || a.embed_url || "";
const length = (s?: number | null) => (s ? (s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : `${s}s`) : "");

/** Plain-text list of titles and links (for copy, email and the share sheet). */
export function shareText(assets: ShareableAsset[]) {
  return assets.filter(linkOf).map((a) => `${a.title}${a.duration_seconds ? ` (${length(a.duration_seconds)})` : ""}\n${linkOf(a)}`).join("\n\n");
}

export function ShareMediaDialog({ assets, onClose }: { assets: ShareableAsset[]; onClose: () => void }) {
  const token = useDashboardActionToken();
  const [people, setPeople] = React.useState<Person[] | null>(null);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [query, setQuery] = React.useState("");
  const [to, setTo] = React.useState<string[]>([]);
  const [note, setNote] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<{ ok: boolean; text: string } | null>(null);
  const [copied, setCopied] = React.useState(false);
  const files = assets.filter(linkOf);
  const noun = files.length === 1 ? "this file" : `these ${files.length} files`;
  const subject = files.length === 1 ? files[0].title : `${files.length} videos from Strategic Income Group`;

  React.useEffect(() => {
    let live = true;
    fetch("/api/admin/media-assets/share", { cache: "no-store" })
      .then(async (r) => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || "Couldn't load your team."); return d.people as Person[]; })
      .then((p) => { if (live) setPeople(p); })
      .catch((e) => { if (live) { setLoadError(e instanceof Error ? e.message : "Couldn't load your team."); setPeople([]); } });
    return () => { live = false; };
  }, []);

  const q = query.trim().toLowerCase();
  const shown = (people ?? []).filter((p) => !q || `${p.name} ${p.email}`.toLowerCase().includes(q));
  const toggle = (id: string) => setTo((t) => (t.includes(id) ? t.filter((x) => x !== id) : [...t, id]));

  async function send() {
    setBusy(true); setResult(null);
    try {
      const res = await fetch("/api/admin/media-assets/share", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-sig-action-token": token },
        body: JSON.stringify({ actionToken: token, assetIds: files.map((f) => f.id), recipientIds: to, note }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "Share failed.");
      const names: string[] = d.sent ?? [];
      setResult({
        ok: true,
        text: `Sent to ${names.join(", ")} in Messages.${d.failed?.length ? ` Couldn't reach ${d.failed.join(", ")}.` : ""}`,
      });
      setTo([]); setNote("");
    } catch (e) {
      setResult({ ok: false, text: e instanceof Error ? e.message : "Share failed." });
    } finally {
      setBusy(false);
    }
  }

  async function copyLinks() {
    await navigator.clipboard?.writeText(shareText(files));
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  const canNativeShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Share2 className="h-4 w-4 text-gold" /> Share {files.length === 1 ? files[0].title : `${files.length} files`}</DialogTitle>
          <DialogDescription>Send {noun} to someone on the SIG team, or copy the links to send another way.</DialogDescription>
        </DialogHeader>

        {files.length > 1 ? (
          <ul className="max-h-28 space-y-1 overflow-y-auto rounded-lg border bg-muted/30 p-2 text-xs">
            {files.map((f) => <li key={f.id} className="truncate">{f.title}{f.duration_seconds ? <span className="text-muted-foreground"> · {length(f.duration_seconds)}</span> : null}</li>)}
          </ul>
        ) : null}

        <div className="space-y-2">
          <p className="text-sm font-medium">Send to</p>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search the team…" aria-label="Search the team" className="h-9 pl-8" />
          </div>
          <ul role="listbox" aria-multiselectable="true" aria-label="Team members" className="max-h-52 overflow-y-auto rounded-lg border p-1">
            {people === null ? (
              <li className="flex justify-center py-6"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></li>
            ) : loadError ? (
              <li className="px-3 py-4 text-sm text-destructive">{loadError}</li>
            ) : shown.length === 0 ? (
              <li className="px-3 py-4 text-center text-sm text-muted-foreground">{q ? `No one matches “${query}”.` : "No other staff accounts yet."}</li>
            ) : shown.map((p) => {
              const on = to.includes(p.id);
              return (
                <li key={p.id} role="option" aria-selected={on}>
                  <label className={cn("flex cursor-pointer items-center gap-3 rounded-md px-2.5 py-2 hover:bg-muted/60", on && "bg-primary/5")}>
                    <Checkbox checked={on} onChange={() => toggle(p.id)} aria-label={p.name} />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{p.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">{p.email}</span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} rows={3} placeholder="Add a note (optional)" aria-label="Note" />
          <p className="text-xs text-muted-foreground">Arrives in their dashboard Messages, with an email or text alert based on their message settings.</p>
        </div>

        {result ? (
          <p role="status" className={cn("rounded-lg border px-3 py-2 text-sm", result.ok ? "border-primary/30 bg-primary/5 text-primary" : "border-destructive/30 bg-destructive/5 text-destructive")}>{result.text}</p>
        ) : null}

        <DialogFooter className="flex-col gap-2 sm:flex-row sm:justify-between">
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => void copyLinks()}>
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied ? "Copied" : files.length === 1 ? "Copy link" : "Copy links"}
            </Button>
            <Button type="button" variant="outline" size="sm" asChild>
              <a href={`mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(shareText(files))}`}><Mail className="h-4 w-4" /> Email</a>
            </Button>
            {canNativeShare ? (
              <Button type="button" variant="outline" size="sm" onClick={() => void navigator.share({ title: subject, text: shareText(files) }).catch(() => undefined)}>
                <Share2 className="h-4 w-4" /> More…
              </Button>
            ) : null}
          </div>
          <Button type="button" onClick={() => void send()} disabled={busy || !to.length || !files.length}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} {to.length > 1 ? `Send to ${to.length} people` : "Send"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
