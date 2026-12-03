"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FileText, Loader2, Paperclip, Send, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ACCEPT, MAX_FILE } from "@/lib/client/files";
import type { ClientMessage, MessagePage } from "@/lib/client/types";
import { cn } from "@/lib/utils";

const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Phoenix" });
const merge = (a: ClientMessage[], b: ClientMessage[]) => [...new Map([...a, ...b].map((m) => [m.id, m])).values()].sort((x, y) => x.at.localeCompare(y.at));

type Props = {
  side: "client" | "staff";
  first: MessagePage | null;
  load: (before?: string) => Promise<MessagePage>;
  send: (body: string, file: File | null) => Promise<void>;
  /** Off in the sample preview: nothing is loaded or marked read. */
  live?: boolean;
  onSeen?: (lastId: string) => void;
  /** The client's photo, for staff. */
  photo?: (name: string) => React.ReactNode;
  openFile: (id: string) => void;
  empty: string;
  note: string;
};

export function Thread({ side, first, load, send, live = true, onSeen, photo, openFile, empty, note }: Props) {
  const [list, setList] = useState<ClientMessage[]>(first?.messages ?? []);
  const [more, setMore] = useState(first?.more ?? false);
  const [ready, setReady] = useState(Boolean(first));
  const [body, setBody] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const pick = useRef<HTMLInputElement>(null);
  const seen = useRef(onSeen);
  seen.current = onSeen;
  const last = list.at(-1)?.id;

  const refresh = useCallback(async () => {
    const p = await load();
    setList((l) => merge(l, p.messages));
    setReady((r) => {
      if (!r) setMore(p.more);
      return true;
    });
  }, [load]);

  // Checks for new messages only while someone is using the page, so an open tab can't keep a login alive.
  useEffect(() => {
    if (!live) return;
    let used = Date.now();
    const touch = () => { used = Date.now(); };
    const tick = () => { if (!document.hidden && Date.now() - used < 3 * 60_000) void refresh().catch(() => {}); };
    const back = () => { touch(); tick(); };
    const events = ["pointerdown", "keydown"] as const;
    events.forEach((e) => window.addEventListener(e, touch));
    window.addEventListener("focus", back);
    const t = setInterval(tick, 20_000);
    if (!first) refresh().catch((e) => setError((e as Error).message));
    return () => {
      events.forEach((e) => window.removeEventListener(e, touch));
      window.removeEventListener("focus", back);
      clearInterval(t);
    };
  }, [refresh, first, live]);

  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
    if (live && last && !document.hidden) seen.current?.(last);
  }, [last, live]);

  const submit = async () => {
    if (busy || (!body.trim() && !file)) return;
    setBusy(true);
    setError("");
    try {
      await send(body, file);
      setBody("");
      setFile(null);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };

  return (
    <div className="sig-dash-card flex h-[calc(100dvh-19rem)] min-h-96 flex-col overflow-hidden">
      <div ref={box} role="log" aria-label="Messages" tabIndex={0} className="flex-1 space-y-4 overflow-y-auto p-4 dark:[color-scheme:dark] sm:p-6">
        {more ? <div className="text-center"><Button variant="outline" onClick={() => void load(list[0]?.at).then((p) => { setList((l) => merge(p.messages, l)); setMore(p.more); }).catch((e) => setError((e as Error).message))}>Show older messages</Button></div> : null}
        {!ready && !error ? <p className="text-muted-foreground">Loading…</p> : null}
        {ready && !list.length ? <p className="text-lg text-muted-foreground">{empty}</p> : null}
        {list.map((m) => {
          const mine = m.from === side;
          return (
            <div key={m.id} className={cn("flex flex-col", mine ? "items-end" : "items-start")}>
              <p className="mb-1 flex items-center gap-2 text-sm text-muted-foreground">{!mine && photo ? photo(m.name) : null}<span>{mine && side === "client" ? "You" : m.name}{side === "client" && !mine ? ", SIG" : ""} · {when(m.at)}</span></p>
              <div className={cn("max-w-[85%] space-y-2 rounded-2xl px-4 py-3 text-base sm:max-w-[70%]", mine ? "bg-primary text-primary-foreground" : "bg-muted")}>
                {m.body ? <p className="whitespace-pre-wrap break-words">{m.body}</p> : null}
                {m.file ? (m.file.id
                  ? <button type="button" onClick={() => openFile(m.file!.id!)} className="flex max-w-full items-center gap-2 text-left font-medium underline"><FileText className="h-5 w-5 shrink-0" aria-hidden /> <span className="min-w-0 break-words">{m.file.title}</span></button>
                  : <p className="flex items-center gap-2 italic"><FileText className="h-5 w-5 shrink-0" aria-hidden /> {m.file.title}</p>) : null}
              </div>
            </div>
          );
        })}
      </div>
      <form className="space-y-2 border-t p-3 sm:p-4" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        {error ? <p role="alert" className="text-destructive">{error}</p> : null}
        {file ? <p className="flex items-center gap-2 text-sm"><Paperclip className="h-4 w-4 shrink-0" aria-hidden /> <span className="min-w-0 truncate">{file.name}</span><button type="button" aria-label="Remove file" className="rounded p-2 hover:bg-accent hover:text-accent-foreground" onClick={() => setFile(null)}><X className="h-4 w-4" /></button></p> : null}
        <div className="flex items-end gap-2">
          <input ref={pick} type="file" accept={ACCEPT} className="hidden" aria-hidden tabIndex={-1} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) { setError(f.size > MAX_FILE ? "That file is over 25 MB." : ""); setFile(f.size > MAX_FILE ? null : f); } }} />
          <Button type="button" variant="outline" className="h-12 w-12 shrink-0 p-0" aria-label="Add a file" disabled={busy} onClick={() => pick.current?.click()}><Paperclip className="h-5 w-5" /></Button>
          <Textarea aria-label="Your message" rows={1} maxLength={5000} placeholder="Write a message" className="max-h-40 min-h-12 flex-1 resize-none text-base" value={body} onChange={(e) => setBody(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void submit(); } }} />
          <Button type="submit" className="h-12 shrink-0 px-4 text-base" disabled={busy || (!body.trim() && !file)}>{busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}<span className="sr-only sm:not-sr-only">Send</span></Button>
        </div>
        <p className="text-xs text-muted-foreground">{note}</p>
      </form>
    </div>
  );
}
