"use client";

import { useEffect, useState } from "react";
import { ChevronRight, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { KindIcon, useCloudApi } from "./cloud-api";
import type { CloudDrive, CloudItem } from "@/lib/cloud/types";

type Listing = { folder: CloudItem; items: CloudItem[] };

/**
 * Browse folders and pick one (Move, Link client folder). `drives` lets the person switch
 * library; otherwise it stays in `driveId`.
 */
export function FolderPicker({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  driveId,
  drives,
  disabledIds = [],
  allowRoot = true,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  confirmLabel: string;
  driveId: string;
  drives?: CloudDrive[];
  /** Folders that can't be chosen (e.g. the items being moved). */
  disabledIds?: string[];
  /** false = the library root itself can't be picked (a client folder must be a real folder). */
  allowRoot?: boolean;
  onPick: (folder: CloudItem) => Promise<void> | void;
}) {
  const { get } = useCloudApi();
  const [drive, setDrive] = useState(driveId);
  const [itemId, setItemId] = useState<string | null>(null);
  const [listing, setListing] = useState<Listing | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setDrive(driveId);
      setItemId(null);
    }
  }, [open, driveId]);

  useEffect(() => {
    if (!open || !drive) return;
    let live = true;
    setLoading(true);
    setError(null);
    get<Listing>("children", { drive, item: itemId })
      .then((l) => live && setListing(l))
      .catch((e) => live && setError(e.message))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [open, drive, itemId, get]);

  const crumbs = (listing?.folder.path ?? "").split("/").filter(Boolean);
  const atRoot = !listing?.folder.path;
  const folders = (listing?.items ?? []).filter((i) => i.isFolder);
  const blocked = listing ? disabledIds.includes(listing.folder.id) || (atRoot && !allowRoot) : true;

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>

        {drives && drives.length > 1 ? (
          <Select value={drive} onValueChange={(v) => { setDrive(v); setItemId(null); }}>
            <SelectTrigger aria-label="Library"><SelectValue /></SelectTrigger>
            <SelectContent>
              {drives.map((d) => (
                <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}

        <nav aria-label="Folder path" className="flex flex-wrap items-center gap-1 text-sm">
          <button type="button" onClick={() => setItemId(null)} className="rounded px-1.5 py-0.5 font-medium hover:bg-muted">
            {drives?.find((d) => d.id === drive)?.name ?? "Library"}
          </button>
          {crumbs.map((c, i) => (
            <span key={i} className="flex items-center gap-1 text-muted-foreground">
              <ChevronRight className="h-3.5 w-3.5" />
              <span className={i === crumbs.length - 1 ? "font-medium text-foreground" : ""}>{c}</span>
            </span>
          ))}
        </nav>

        <div className="max-h-72 min-h-40 overflow-y-auto rounded-lg border">
          {loading ? (
            <div className="flex h-40 items-center justify-center text-sm text-muted-foreground"><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading folders…</div>
          ) : error ? (
            <p className="p-4 text-sm text-destructive">{error}</p>
          ) : folders.length ? (
            <ul className="divide-y">
              {folders.map((f) => (
                <li key={f.id}>
                  <button
                    type="button"
                    disabled={disabledIds.includes(f.id)}
                    onClick={() => setItemId(f.id)}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted disabled:opacity-40"
                  >
                    <KindIcon kind="folder" />
                    <span className="min-w-0 flex-1 truncate">{f.name}</span>
                    <ChevronRight className="h-4 w-4 text-muted-foreground" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="p-4 text-sm text-muted-foreground">No folders in here.</p>
          )}
        </div>
        {error ? null : <p className="text-xs text-muted-foreground">Open a folder, then choose it with the button below.</p>}

        <DialogFooter className="gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>Cancel</Button>
          <Button
            disabled={busy || loading || blocked}
            onClick={async () => {
              if (!listing) return;
              setBusy(true);
              setError(null);
              try {
                await onPick(listing.folder);
                onOpenChange(false);
              } catch (e) {
                setError(e instanceof Error ? e.message : "That didn't work.");
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "Working…" : `${confirmLabel}${listing && !atRoot ? ` “${listing.folder.name}”` : ""}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
