"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Download, ExternalLink, Forward, Loader2, Mail, Paperclip, PenSquare, RefreshCw, Reply, ReplyAll, Search, Send, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useDashboardActionToken } from "@/components/layout/dashboard-action-token";
import { cn } from "@/lib/utils";
import type { CloudStatus } from "@/lib/cloud/types";

// Dashboard → Outlook: the signed-in staff member's own mailbox through Microsoft Graph.

type Person = { name: string | null; email: string | null };
type Summary = { id: string; subject: string; from: Person; to: Person[]; date: string | null; preview: string; isRead: boolean; hasAttachments: boolean; important: boolean; webLink: string | null };
type Message = Summary & { cc: Person[]; html: string; attachments: { id: string; name: string; size: number; contentType: string | null }[] };
type ContactMap = Record<string, { id: string; name: string }>;
type Compose = { mode: "new" | "reply" | "replyAll" | "forward"; to: string; cc: string; subject: string; text: string };

const FOLDERS: [string, string][] = [["inbox", "Inbox"], ["sentitems", "Sent"], ["drafts", "Drafts"], ["archive", "Archive"], ["deleteditems", "Deleted"]];

class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

function useMailApi() {
  const token = useDashboardActionToken();
  const get = useCallback(
    async <T,>(params: Record<string, string | null | undefined>): Promise<T> => {
      const q = new URLSearchParams();
      for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
      const res = await fetch(`/api/microsoft/mail?${q}`, { headers: { "x-sig-action-token": token }, cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new ApiError(json.error ?? "Something went wrong.", res.status);
      return json as T;
    },
    [token],
  );
  const post = useCallback(
    async (body: Record<string, unknown>) => {
      const res = await fetch("/api/microsoft/mail", {
        method: "POST",
        headers: { "content-type": "application/json", "x-sig-action-token": token },
        body: JSON.stringify({ ...body, actionToken: token }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new ApiError(json.error ?? "Something went wrong.", res.status);
      return json;
    },
    [token],
  );
  return { get, post, token };
}

const who = (p: Person) => p.name || p.email || "Unknown";
function when(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  const today = new Date();
  return d.toDateString() === today.toDateString()
    ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : d.toLocaleDateString([], { month: "short", day: "numeric", year: d.getFullYear() === today.getFullYear() ? undefined : "numeric" });
}
const fmtSize = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`);

/** The email's own HTML, isolated: no scripts, no access to the dashboard, links open in a new tab. */
function MessageFrame({ html }: { html: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(400);
  const doc = useMemo(
    () =>
      `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: data: cid:; style-src 'unsafe-inline'; font-src https: data:"><base target="_blank"><style>body{margin:0;padding:16px;font-family:Calibri,Arial,sans-serif;font-size:14px;color:#1a1a1a;background:#fff;word-wrap:break-word}img{max-width:100%;height:auto}</style></head><body>${html}</body></html>`,
    [html],
  );
  return (
    <iframe
      ref={ref}
      title="Email message"
      // allow-same-origin is needed only to measure the height; scripts stay off, so the email can't run anything.
      sandbox="allow-popups allow-popups-to-escape-sandbox allow-same-origin"
      srcDoc={doc}
      className="w-full rounded-md border bg-white"
      style={{ height }}
      onLoad={() => {
        const h = ref.current?.contentDocument?.documentElement.scrollHeight;
        if (h) setHeight(Math.min(Math.max(h + 8, 200), 4000));
      }}
    />
  );
}

export function OutlookMail() {
  const { get, post, token } = useMailApi();
  const [status, setStatus] = useState<CloudStatus | null>(null);
  const [folder, setFolder] = useState("inbox");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [items, setItems] = useState<Summary[]>([]);
  const [contacts, setContacts] = useState<ContactMap>({});
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [opening, setOpening] = useState(false);
  const [compose, setCompose] = useState<Compose | null>(null);
  const [sending, setSending] = useState(false);
  const [composeError, setComposeError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/cloud?action=status", { headers: { "x-sig-action-token": token }, cache: "no-store" })
      .then((r) => r.json())
      .then((j) => setStatus(j as CloudStatus))
      .catch(() => setStatus(null));
  }, [token]);

  const ready = Boolean(status?.connected && status.features?.mail);

  const load = useCallback(
    async (more = false) => {
      setLoading(true);
      setError(null);
      try {
        const res = await get<{ items: Summary[]; next: string | null; contacts: ContactMap }>(
          more && next ? { action: "list", folder, next } : { action: "list", folder, q: search || null },
        );
        setItems((prev) => (more ? [...prev, ...res.items] : res.items));
        setContacts((prev) => ({ ...(more ? prev : {}), ...res.contacts }));
        setNext(res.next);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Couldn't load your mail.");
      } finally {
        setLoading(false);
      }
    },
    [get, folder, search, next],
  );

  useEffect(() => {
    if (ready) void load(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, folder, search]);

  async function open(id: string) {
    setSelected(id);
    setMessage(null);
    setOpening(true);
    setError(null);
    try {
      const { message: m } = await get<{ message: Message }>({ action: "message", id });
      setMessage(m);
      if (!m.isRead) {
        setItems((prev) => prev.map((x) => (x.id === id ? { ...x, isRead: true } : x)));
        void post({ action: "read", id, isRead: true }).catch(() => undefined);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't open that email.");
      setSelected(null);
    } finally {
      setOpening(false);
    }
  }

  function startCompose(mode: Compose["mode"]) {
    setComposeError(null);
    if (mode === "new" || !message) return setCompose({ mode: "new", to: "", cc: "", subject: "", text: "" });
    const subject = mode === "forward" ? `Fw: ${message.subject}` : `Re: ${message.subject}`;
    setCompose({ mode, to: mode === "forward" ? "" : message.from.email ?? "", cc: "", subject, text: "" });
  }

  async function send() {
    if (!compose) return;
    setSending(true);
    setComposeError(null);
    try {
      if (compose.mode === "new") await post({ action: "send", to: compose.to, cc: compose.cc, subject: compose.subject, text: compose.text });
      else await post({ action: "respond", id: message?.id, mode: compose.mode, text: compose.text, to: compose.to });
      setCompose(null);
      setNotice(compose.mode === "forward" ? "Forwarded." : "Sent. It's in your Sent Items in Outlook.");
      setTimeout(() => setNotice(null), 5000);
    } catch (e) {
      setComposeError(e instanceof Error ? e.message : "Couldn't send.");
    } finally {
      setSending(false);
    }
  }

  if (status === null) {
    return <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading…</p>;
  }
  if (!ready) {
    return (
      <Card className="flex flex-col items-center gap-3 p-8 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10"><Mail className="h-5 w-5 text-primary" aria-hidden /></div>
        <h2 className="font-semibold">{status.connected ? "Allow Outlook mail" : "Connect your Microsoft 365 account"}</h2>
        <p className="max-w-md text-sm text-muted-foreground">
          {status.connected
            ? "Your Microsoft 365 sign-in is from before Outlook was added. Reconnect once to read and send mail here."
            : "Read and send mail from your own Outlook mailbox. You only do this once."}
        </p>
        {status.configured ? (
          <Button asChild><a href="/api/microsoft/connect?returnTo=/dashboard/outlook">{status.connected ? "Reconnect Microsoft 365" : "Connect Microsoft 365"}</a></Button>
        ) : (
          <p className="text-sm text-muted-foreground">An admin needs to set up Microsoft 365 in Credentials first.</p>
        )}
      </Card>
    );
  }

  const contactFor = (p: Person) => (p.email ? contacts[p.email] : undefined);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Select value={folder} onValueChange={(v) => { setFolder(v); setSelected(null); setMessage(null); }}>
          <SelectTrigger className="w-36" aria-label="Folder"><SelectValue /></SelectTrigger>
          <SelectContent>{FOLDERS.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
        </Select>
        <form
          className="relative min-w-48 flex-1"
          onSubmit={(e) => { e.preventDefault(); setSearch(query.trim()); setSelected(null); setMessage(null); }}
        >
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search this folder" className="pl-8" aria-label="Search mail" />
        </form>
        <Button variant="outline" size="icon" onClick={() => load(false)} disabled={loading} aria-label="Refresh">
          <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} aria-hidden />
        </Button>
        <Button onClick={() => startCompose("new")}><PenSquare className="h-4 w-4" aria-hidden /> New email</Button>
      </div>

      <p className="text-xs text-muted-foreground">Signed in as {status.email}.{search ? ` Showing results for "${search}".` : ""}</p>
      {notice ? <p className="text-sm text-emerald-700 dark:text-emerald-400" role="status">{notice}</p> : null}
      {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}

      <div className="grid gap-3 lg:grid-cols-[minmax(280px,2fr)_3fr]">
        <Card className={cn("overflow-hidden", selected && "hidden lg:block")}>
          <ul className="divide-y" aria-label="Messages">
            {items.map((m) => {
              const p = folder === "sentitems" || folder === "drafts" ? m.to[0] ?? { name: null, email: null } : m.from;
              const linked = contactFor(p);
              return (
                <li key={m.id}>
                  <button
                    type="button"
                    onClick={() => open(m.id)}
                    className={cn("flex w-full flex-col gap-0.5 px-4 py-3 text-left transition-colors hover:bg-accent", selected === m.id && "bg-accent")}
                  >
                    <span className="flex items-center gap-2">
                      {!m.isRead ? <span className="h-2 w-2 shrink-0 rounded-full bg-primary" aria-label="Unread" /> : null}
                      <span className={cn("truncate text-sm", !m.isRead ? "font-semibold" : "font-medium")}>{who(p)}</span>
                      {linked ? <UserRound className="h-3.5 w-3.5 shrink-0 text-primary" aria-label="SIG contact" /> : null}
                      <span className="ml-auto shrink-0 text-xs text-muted-foreground">{when(m.date)}</span>
                    </span>
                    <span className={cn("flex items-center gap-1.5 truncate text-sm", !m.isRead && "font-semibold")}>
                      {m.hasAttachments ? <Paperclip className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label="Has attachments" /> : null}
                      <span className="truncate">{m.subject}</span>
                    </span>
                    <span className="line-clamp-2 text-xs text-muted-foreground">{m.preview}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          {!loading && !items.length ? <p className="p-6 text-center text-sm text-muted-foreground">{search ? "Nothing matches that search." : "This folder is empty."}</p> : null}
          {loading && !items.length ? <p className="flex items-center justify-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading…</p> : null}
          {next ? (
            <div className="border-t p-2 text-center">
              <Button variant="ghost" size="sm" onClick={() => load(true)} disabled={loading}>{loading ? "Loading…" : "Load more"}</Button>
            </div>
          ) : null}
        </Card>

        <Card className={cn("min-h-64 p-4", !selected && "hidden lg:block")}>
          {!selected ? (
            <p className="py-16 text-center text-sm text-muted-foreground">Choose an email to read it.</p>
          ) : opening || !message ? (
            <p className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Opening…</p>
          ) : (
            <div className="space-y-4">
              <Button variant="ghost" size="sm" className="lg:hidden" onClick={() => { setSelected(null); setMessage(null); }}>
                <ArrowLeft className="h-4 w-4" aria-hidden /> Back
              </Button>
              <div className="space-y-1">
                <h2 className="text-lg font-semibold leading-snug">{message.subject}</h2>
                <p className="text-sm">
                  <span className="font-medium">{who(message.from)}</span>
                  {message.from.email && message.from.name ? <span className="text-muted-foreground"> &lt;{message.from.email}&gt;</span> : null}
                  {contactFor(message.from) ? (
                    <Link href={`/dashboard/contacts?contact=${contactFor(message.from)!.id}`} className="ml-2 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                      <UserRound className="h-3 w-3" aria-hidden /> SIG contact
                    </Link>
                  ) : null}
                </p>
                <p className="text-xs text-muted-foreground">
                  To {message.to.map(who).join(", ") || "—"}
                  {message.cc.length ? ` · Cc ${message.cc.map(who).join(", ")}` : ""} · {message.date ? new Date(message.date).toLocaleString() : ""}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => startCompose("reply")}><Reply className="h-4 w-4" aria-hidden /> Reply</Button>
                <Button size="sm" variant="outline" onClick={() => startCompose("replyAll")}><ReplyAll className="h-4 w-4" aria-hidden /> Reply all</Button>
                <Button size="sm" variant="outline" onClick={() => startCompose("forward")}><Forward className="h-4 w-4" aria-hidden /> Forward</Button>
                {message.webLink ? (
                  <Button size="sm" variant="ghost" asChild>
                    <a href={message.webLink} target="_blank" rel="noreferrer"><ExternalLink className="h-4 w-4" aria-hidden /> Open in Outlook</a>
                  </Button>
                ) : null}
              </div>
              {message.attachments.length ? (
                <ul className="flex flex-wrap gap-2" aria-label="Attachments">
                  {message.attachments.map((a) => (
                    <li key={a.id}>
                      <a
                        href={`/api/microsoft/mail?${new URLSearchParams({ action: "attachment", id: message.id, att: a.id })}`}
                        className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs transition-colors hover:bg-accent"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden /> {a.name} <span className="text-muted-foreground">({fmtSize(a.size)})</span>
                      </a>
                    </li>
                  ))}
                </ul>
              ) : null}
              <MessageFrame html={message.html} />
            </div>
          )}
        </Card>
      </div>

      <Dialog open={Boolean(compose)} onOpenChange={(o) => !o && !sending && setCompose(null)}>
        <DialogContent className="max-w-2xl">
          {compose ? (
            <form onSubmit={(e) => { e.preventDefault(); void send(); }} className="space-y-3">
              <DialogHeader>
                <DialogTitle>{compose.mode === "new" ? "New email" : compose.mode === "forward" ? "Forward" : compose.mode === "replyAll" ? "Reply all" : "Reply"}</DialogTitle>
                <DialogDescription>
                  Sent from {status.email} through Outlook, and saved in your Sent Items.
                  {compose.mode !== "new" ? " The original email is included below your message." : ""}
                </DialogDescription>
              </DialogHeader>
              {compose.mode === "new" || compose.mode === "forward" ? (
                <div className="space-y-1.5">
                  <Label htmlFor="mail-to">To</Label>
                  <Input id="mail-to" value={compose.to} onChange={(e) => setCompose({ ...compose, to: e.target.value })} placeholder="name@example.com, another@example.com" autoFocus />
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  To {compose.mode === "replyAll" ? "everyone on the email" : compose.to || who(message?.from ?? { name: null, email: null })}
                </p>
              )}
              {compose.mode === "new" ? (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="mail-cc">Cc</Label>
                    <Input id="mail-cc" value={compose.cc} onChange={(e) => setCompose({ ...compose, cc: e.target.value })} placeholder="Optional" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="mail-subject">Subject</Label>
                    <Input id="mail-subject" value={compose.subject} onChange={(e) => setCompose({ ...compose, subject: e.target.value })} />
                  </div>
                </>
              ) : null}
              <div className="space-y-1.5">
                <Label htmlFor="mail-text">Message</Label>
                <Textarea id="mail-text" rows={10} value={compose.text} onChange={(e) => setCompose({ ...compose, text: e.target.value })} autoFocus={compose.mode !== "new" && compose.mode !== "forward"} />
              </div>
              {composeError ? <p className="text-sm text-destructive" role="alert">{composeError}</p> : null}
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => setCompose(null)} disabled={sending}>Cancel</Button>
                <Button type="submit" disabled={sending}>
                  {sending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />} Send
                </Button>
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
