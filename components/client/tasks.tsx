"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { CheckCircle2, FileUp, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ClientTask } from "@/lib/client/types";
import { CONTACT } from "@/lib/public-site/site-data";
import { clientPost } from "./questions";
import { postForm, UploadDialog } from "./upload-dialog";

const API = "/api/client/tasks";
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Phoenix" });
export const dueText = (due: string) => {
  const t = new Date(`${due}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
  return due < today() ? `Was due ${t}` : due === today() ? "Due today" : `Due ${t}`;
};

export function ClientTasks({ tasks }: { tasks: ClientTask[] | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [sending, setSending] = useState<ClientTask | null>(null);
  const head = <div><h1 className="font-serif text-4xl">To-dos</h1><p className="mt-2 text-lg text-muted-foreground">Things SIG needs from you.</p></div>;
  if (!tasks) return <div className="space-y-4">{head}<p className="sig-dash-card p-6 text-lg text-muted-foreground">To-dos are coming soon. Questions? Call <a className="font-semibold hover:underline" href={CONTACT.phoneHref}>{CONTACT.phone}</a>.</p></div>;
  const open = tasks.filter((t) => t.status === "open");
  const finished = tasks.filter((t) => t.status === "done").sort((a, b) => (b.doneAt ?? "").localeCompare(a.doneAt ?? "")).slice(0, 20);
  const finish = async (t: ClientTask) => {
    setBusy(t.id);
    setError("");
    setDone("");
    try {
      await clientPost(API, { action: "done", id: t.id });
      setDone(`Done: ${t.title}`);
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy("");
    router.refresh();
  };
  return (
    <div className="space-y-6">
      {head}
      {error ? <p role="alert" className="text-destructive">{error}</p> : null}
      {done ? <p role="status" className="flex items-center gap-3 rounded-xl border border-brand-sage/40 bg-brand-sage/10 p-4 text-base"><CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden /> {done}</p> : null}
      {open.length ? (
        <ul className="grid items-start gap-4 xl:grid-cols-2">{open.map((t) => (
          <li key={t.id} className="sig-dash-card space-y-3 p-5 sm:p-6">
            <h2 className="break-words font-serif text-2xl leading-snug">{t.title}</h2>
            {t.due ? <p className={t.due < today() ? "text-base font-semibold text-destructive" : "text-base font-semibold"}>{dueText(t.due)}</p> : null}
            {t.details ? <p className="whitespace-pre-line break-words text-base">{t.details}</p> : null}
            <div className="flex flex-wrap gap-2">
              {t.wantsFile ? <Button className="h-12 text-base" onClick={() => { setDone(""); setSending(t); }}><FileUp className="h-5 w-5" aria-hidden /> Send the file</Button> : null}
              <Button variant={t.wantsFile ? "outline" : "default"} className="h-12 text-base" disabled={Boolean(busy)} onClick={() => void finish(t)}>{busy === t.id ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Mark as done</Button>
            </div>
          </li>
        ))}</ul>
      ) : <p className="sig-dash-card p-6 text-lg text-muted-foreground">You&rsquo;re all caught up.</p>}
      {finished.length ? (
        <section className="space-y-3">
          <h2 className="font-serif text-2xl">Done</h2>
          <ul className="sig-dash-card divide-y">{finished.map((t) => <li key={t.id} className="flex items-center gap-3 px-5 py-4 text-base"><CheckCircle2 className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden /> <span className="min-w-0 break-words">{t.title}</span></li>)}</ul>
        </section>
      ) : null}
      {sending ? (
        <UploadDialog
          title={sending.title} text="Only you and your SIG team can see this file. You can send more than one." button="Send"
          onClose={() => setSending(null)}
          send={async (file, category) => {
            await postForm("/api/client/documents", { file, category, taskId: sending.id });
            setSending(null);
            setDone("File sent. Send another, or mark the to-do as done.");
            router.refresh();
          }}
        />
      ) : null}
    </div>
  );
}
