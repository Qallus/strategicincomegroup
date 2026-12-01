"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Cloud, ExternalLink, FolderPlus, Link2, Loader2, Unlink, UploadCloud } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FolderPicker } from "./folder-picker";
import { CloudApiError, KindIcon, fmtWhen, uploadFile, useCloudApi } from "./cloud-api";
import { fileKind, type ClientFolder, type CloudDrive, type CloudItem } from "@/lib/cloud/types";

type State = { link: ClientFolder | null; items: CloudItem[]; suggestedName: string; missing?: boolean };

/** The client's SharePoint folder, on their contact: create, link, browse, upload, unlink. */
export function ClientFolderPanel({ contactId }: { contactId: string }) {
  const { get, post } = useCloudApi();
  const [state, setState] = useState<State | null>(null);
  const [problem, setProblem] = useState<{ text: string; code: string | null } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [drives, setDrives] = useState<CloudDrive[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setProblem(null);
    try {
      setState(await get<State>("client_folder", { contact: contactId }));
    } catch (e) {
      setProblem({ text: e instanceof Error ? e.message : "Couldn't load the client folder.", code: e instanceof CloudApiError ? e.code : null });
    }
  }, [contactId, get]);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(label: string, fn: () => Promise<unknown>) {
    setBusy(label);
    setProblem(null);
    try {
      await fn();
      await load();
    } catch (e) {
      setProblem({ text: e instanceof Error ? e.message : "That didn't work.", code: e instanceof CloudApiError ? e.code : null });
    } finally {
      setBusy(null);
    }
  }

  const returnTo = typeof window === "undefined" ? "/dashboard/contacts" : `${window.location.pathname}${window.location.search}`;

  return (
    <section className="mt-6 rounded-xl border p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold"><Cloud className="h-4 w-4 text-primary" /> Client folder</h3>
        {state?.link?.webUrl ? (
          <a href={state.link.webUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
            Open in SharePoint <ExternalLink className="h-3 w-3" />
          </a>
        ) : null}
      </div>

      {problem?.code === "not_connected" ? (
        <div className="space-y-2 text-sm">
          <p className="text-muted-foreground">Connect your Microsoft 365 account to see this client&apos;s files.</p>
          <Button asChild size="sm"><a href={`/api/microsoft/connect?returnTo=${encodeURIComponent(returnTo)}`}>Connect Microsoft 365</a></Button>
        </div>
      ) : problem?.code === "not_configured" ? (
        <p className="text-sm text-muted-foreground">Cloud isn&apos;t set up yet. An admin adds Microsoft 365 in Credentials.</p>
      ) : !state && !problem ? (
        <p className="flex items-center text-sm text-muted-foreground"><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading…</p>
      ) : state && !state.link ? (
        <div className="space-y-3 text-sm">
          <p className="text-muted-foreground">No folder linked yet. Create one in the Clients library, or link a folder that already exists.</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={Boolean(busy)} onClick={() => void act("create", () => post("create_client_folder", { contact: contactId }))}>
              {busy === "create" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FolderPlus className="h-3.5 w-3.5" />} Create “{state.suggestedName}”
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={Boolean(busy)}
              onClick={async () => {
                if (!drives.length) {
                  try {
                    setDrives((await get<{ drives: CloudDrive[] }>("drives")).drives);
                  } catch (e) {
                    setProblem({ text: e instanceof Error ? e.message : "Couldn't load libraries.", code: null });
                    return;
                  }
                }
                setPicking(true);
              }}
            >
              <Link2 className="h-3.5 w-3.5" /> Link existing folder
            </Button>
          </div>
        </div>
      ) : state?.link ? (
        <div className="space-y-3">
          <p className="truncate text-sm font-medium">{state.link.name}</p>
          {state.missing ? (
            <p className="text-sm text-destructive">The linked folder was moved, deleted or you no longer have access. Link it again.</p>
          ) : state.items.length ? (
            <ul className="divide-y rounded-lg border text-sm">
              {state.items.slice(0, 12).map((i) => (
                <li key={i.id}>
                  {i.isFolder ? (
                    <Link href={`/dashboard/cloud?drive=${encodeURIComponent(i.driveId)}&item=${encodeURIComponent(i.id)}`} className="flex items-center gap-2 px-3 py-2 hover:bg-muted">
                      <KindIcon kind="folder" /> <span className="min-w-0 flex-1 truncate">{i.name}</span>
                      <span className="text-xs text-muted-foreground">{fmtWhen(i.modified)}</span>
                    </Link>
                  ) : (
                    <a href={i.webUrl ?? "#"} target="_blank" rel="noreferrer" className="flex items-center gap-2 px-3 py-2 hover:bg-muted">
                      <KindIcon kind={fileKind(i)} /> <span className="min-w-0 flex-1 truncate">{i.name}</span>
                      <span className="text-xs text-muted-foreground">{fmtWhen(i.modified)}</span>
                    </a>
                  )}
                </li>
              ))}
              {state.items.length > 12 ? (
                <li>
                  <Link href={`/dashboard/cloud?drive=${encodeURIComponent(state.link.driveId)}&item=${encodeURIComponent(state.link.itemId)}`} className="block px-3 py-2 text-xs text-primary hover:underline">
                    All {state.items.length} items in Cloud →
                  </Link>
                </li>
              ) : null}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">The folder is empty.</p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={Boolean(busy) || state.missing} onClick={() => fileRef.current?.click()}>
              {busy === "upload" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UploadCloud className="h-3.5 w-3.5" />} Upload
            </Button>
            <Button size="sm" variant="outline" asChild>
              <Link href={`/dashboard/cloud?drive=${encodeURIComponent(state.link.driveId)}&item=${encodeURIComponent(state.link.itemId)}`}>Open in Cloud</Link>
            </Button>
            <Button size="sm" variant="ghost" disabled={Boolean(busy)} onClick={() => void act("unlink", () => post("unlink", { contact: contactId }))}>
              <Unlink className="h-3.5 w-3.5" /> Unlink
            </Button>
          </div>
          <input
            ref={fileRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = "";
              const link = state.link;
              if (!files.length || !link) return;
              void act("upload", async () => {
                for (const f of files) await uploadFile(post, link.driveId, link.itemId, f, () => undefined);
              });
            }}
          />
        </div>
      ) : null}

      {problem && problem.code !== "not_connected" && problem.code !== "not_configured" ? <p className="mt-2 text-sm text-destructive">{problem.text}</p> : null}

      {drives.length ? (
        <FolderPicker
          open={picking}
          onOpenChange={setPicking}
          title="Link a client folder"
          description="Open the client's folder, then link it."
          confirmLabel="Link"
          driveId={(drives.find((d) => d.isClients) ?? drives[0]).id}
          drives={drives}
          allowRoot={false}
          onPick={async (folder) => {
            await post("link", { contact: contactId, drive: folder.driveId, item: folder.id });
            await load();
          }}
        />
      ) : null}
    </section>
  );
}
