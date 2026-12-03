"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { CheckCircle2, Download, FileText, FileUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { categoryLabel, CATEGORIES, fileSize } from "@/lib/client/files";
import type { ClientDoc } from "@/lib/client/types";
import { CONTACT } from "@/lib/public-site/site-data";
import { cn } from "@/lib/utils";
import { postForm, UploadDialog } from "./upload-dialog";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Phoenix" });

export function ClientDocuments({ docs, missing }: { docs: ClientDoc[] | null; missing: boolean }) {
  const router = useRouter();
  const [cat, setCat] = useState("all");
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState("");
  if (!docs) return <div className="space-y-4"><h1 className="font-serif text-4xl">Documents</h1><p className="sig-dash-card p-6 text-lg text-muted-foreground">Documents are coming soon. Need a file now? Call <a className="font-semibold hover:underline" href={CONTACT.phoneHref}>{CONTACT.phone}</a>.</p></div>;
  const used = CATEGORIES.filter((c) => docs.some((d) => d.category === c.value));
  const shown = docs.filter((d) => cat === "all" || d.category === cat);
  // The list shows "New" until a file is opened, so refresh when they come back to this tab.
  const opened = () => setTimeout(() => router.refresh(), 1500);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><h1 className="font-serif text-4xl">Documents</h1><p className="mt-2 text-lg text-muted-foreground">Files shared with you, and files you send to SIG.</p></div>
        <Button className="h-12 text-base" onClick={() => { setDone(""); setSending(true); }}><FileUp className="h-5 w-5" aria-hidden /> Send a file</Button>
      </div>
      {missing ? <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-base">We couldn&rsquo;t open that file. It may no longer be shared with you.</p> : null}
      {done ? <p role="status" className="flex items-center gap-3 rounded-xl border border-brand-sage/40 bg-brand-sage/10 p-4 text-base"><CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden /> {done}</p> : null}
      {used.length > 1 ? (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
          {[{ value: "all", label: "All" }, ...used].map((c) => (
            <button key={c.value} type="button" aria-pressed={cat === c.value} onClick={() => setCat(c.value)} className={cn("min-h-11 rounded-full border px-4 text-base", cat === c.value ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent hover:text-accent-foreground")}>{c.label}</button>
          ))}
        </div>
      ) : null}
      {shown.length ? (
        <ul className="sig-dash-card divide-y">{shown.map((d) => (
          <li key={d.id} className="flex items-center gap-4 px-4 py-4 sm:px-5">
            <FileText className="hidden h-6 w-6 shrink-0 text-gold sm:block" aria-hidden />
            {/* Plain links, so nothing is opened (and logged) ahead of time. */}
            <a href={`/api/client/documents/${d.id}`} target="_blank" rel="noopener noreferrer" onClick={opened} className="min-w-0 flex-1 hover:underline">
              <span className="block break-words text-lg font-medium">{d.title}{d.isNew ? <span className="ml-2 inline-block rounded-full bg-brand-gold/20 px-2 py-0.5 align-middle text-xs font-semibold">New</span> : null}</span>
              <span className="text-sm text-muted-foreground">{categoryLabel(d.category)} · {d.from === "You" ? "You sent this" : `From ${d.from}`} · {day(d.at)} · {fileSize(d.size)}</span>
            </a>
            <Button asChild variant="outline" className="h-11 w-11 shrink-0 p-0"><a href={`/api/client/documents/${d.id}?download=1`} aria-label={`Download ${d.title}`} onClick={opened}><Download className="h-5 w-5" aria-hidden /></a></Button>
          </li>
        ))}</ul>
      ) : <p className="sig-dash-card p-6 text-lg text-muted-foreground">No files yet. When SIG shares one, it will show here.</p>}
      {sending ? (
        <UploadDialog
          title="Send a file to SIG" text="Only you and your SIG team can see it." button="Send"
          onClose={() => setSending(false)}
          send={async (file, category) => {
            await postForm("/api/client/documents", { file, category });
            setSending(false);
            setDone("Sent. Your SIG team has it.");
            router.refresh();
          }}
        />
      ) : null}
    </div>
  );
}
