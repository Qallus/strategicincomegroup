"use client";

import { useRef, useState } from "react";
import { FileUp, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FieldSelect } from "@/components/ui/field-select";
import { Label } from "@/components/ui/label";
import { ACCEPT, CATEGORIES, FILE_HELP, fileSize, MAX_FILE } from "@/lib/client/files";

const categories = CATEGORIES.map((c) => ({ value: c.value as string, label: c.label as string }));

/** Pick one file and what it's about. `send` throws the server's plain message. */
export function UploadDialog({ title, text, button, extra, onClose, send }: { title: string; text: string; button: string; extra?: React.ReactNode; onClose: () => void; send: (file: File, category: string) => Promise<void> }) {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [category, setCategory] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pick = (f: File | null | undefined) => {
    if (!f) return;
    setError(f.size > MAX_FILE ? "That file is over 25 MB." : "");
    setFile(f.size > MAX_FILE ? null : f);
  };
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] w-[calc(100%-1.5rem)] max-w-md overflow-y-auto">
        <DialogHeader className="text-left"><DialogTitle>{title}</DialogTitle><DialogDescription className="text-base">{text}</DialogDescription></DialogHeader>
        <input ref={input} type="file" accept={ACCEPT} className="hidden" aria-hidden tabIndex={-1} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
        <button
          type="button"
          disabled={busy}
          onClick={() => input.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); pick(e.dataTransfer.files?.[0]); }}
          className="flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed p-6 text-center text-base transition hover:border-brand-gold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <FileUp className="h-7 w-7 text-gold" aria-hidden />
          {file ? <span className="max-w-full break-words font-semibold">{file.name} <span className="font-normal text-muted-foreground">({fileSize(file.size)})</span></span> : <span className="font-semibold">Choose a file</span>}
          <span className="text-sm text-muted-foreground">{FILE_HELP}</span>
        </button>
        <div className="space-y-2"><Label htmlFor="up-cat" className="text-base">What is it about?</Label><FieldSelect id="up-cat" className="h-12 text-base" placeholder="Choose one" value={category} onChange={setCategory} options={categories} /></div>
        {extra}
        {error ? <p role="alert" className="text-destructive">{error}</p> : null}
        <DialogFooter className="gap-2">
          <Button variant="outline" className="h-11" disabled={busy} onClick={onClose}>Close</Button>
          <Button
            className="h-11"
            disabled={busy || !file || !category}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                await send(file!, category);
              } catch (e) {
                setError((e as Error).message);
                setBusy(false);
              }
            }}
          >{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {busy ? "Sending…" : button}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export async function postForm(url: string, fields: Record<string, string | File>, headers: Record<string, string> = {}) {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.append(k, v);
  const res = await fetch(url, { method: "POST", body, headers });
  if (res.status === 401) window.location.assign(`/login?next=${encodeURIComponent(window.location.pathname)}`);
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? "That didn't work. Please try again.");
}
