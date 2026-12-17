"use client";

import Link from "next/link";
import { useEffect } from "react";
import { Bell, CalendarCheck, CalendarClock, CalendarX2 } from "lucide-react";
import { APPROVAL, toneOfNotice } from "@/lib/client/appointment-status";
import type { ClientNotice } from "@/lib/client/types";
import { cn } from "@/lib/utils";
import { COUNTS_CHANGED } from "./counts";
import { clientPost } from "./questions";

export function ClientNotices({ notices, live = true }: { notices: ClientNotice[]; /** False in the sample-client preview: nothing is marked read. */ live?: boolean }) {
  const unread = live && notices.some((n) => !n.read);
  useEffect(() => {
    if (unread) void clientPost("/api/client/notifications", { action: "read" }).then(() => window.dispatchEvent(new Event(COUNTS_CHANGED))).catch(() => {});
  }, [unread]);
  return (
    <div className="space-y-6">
      <div><h1 className="font-serif text-4xl">Notifications</h1><p className="mt-2 text-lg text-muted-foreground">What&rsquo;s new for you.</p></div>
      {notices.length ? (
        <ul className="sig-dash-card divide-y">{notices.map((n) => (
          <li key={n.id}><Link href={n.href} className="flex items-center gap-4 px-5 py-4 hover:underline">
            <NoticeIcon kind={n.kind} read={n.read} />
            <span className="min-w-0 flex-1"><span className={cn("block text-lg", !n.read && "font-semibold")}>{n.title}{n.read ? null : <span className="sr-only"> (new)</span>}</span><span className="text-sm text-muted-foreground">{new Date(n.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Phoenix" })}</span></span>
          </Link></li>
        ))}</ul>
      ) : <p className="sig-dash-card p-6 text-lg text-muted-foreground">Nothing new right now.</p>}
      <Legend />
    </div>
  );
}

const ICON = { pending: CalendarClock, approved: CalendarCheck, declined: CalendarX2 } as const;

function NoticeIcon({ kind, read }: { kind: string; read: boolean }) {
  const tone = toneOfNotice(kind);
  if (tone === "pending" || tone === "approved" || tone === "declined") {
    const Icon = ICON[tone];
    return (
      <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-full border", APPROVAL[tone].chip)}>
        <Icon className="h-5 w-5" aria-hidden /><span className="sr-only">{APPROVAL[tone].label}</span>
      </span>
    );
  }
  return <span className="flex h-10 w-10 shrink-0 items-center justify-center"><Bell className={cn("h-5 w-5", read ? "text-muted-foreground" : "text-gold")} aria-hidden /></span>;
}

/** What the bell's colors mean. */
function Legend() {
  const rows = [
    { cls: APPROVAL.pending.dot, text: "Amber: an appointment is waiting for your planner's approval" },
    { cls: APPROVAL.approved.dot, text: "Green: your planner approved an appointment" },
    { cls: APPROVAL.declined.dot, text: "Red: your planner couldn't approve a time. Please pick another" },
    { cls: "bg-primary", text: "Navy: anything else that's new" },
  ];
  return (
    <section aria-labelledby="bell-colors" className="sig-dash-card p-5">
      <h2 id="bell-colors" className="text-base font-semibold">What the bell colors mean</h2>
      <p className="mt-1 text-sm text-muted-foreground">The number on the bell is how many new notifications you have. Its color shows the most important one.</p>
      <ul className="mt-3 space-y-2 text-base">{rows.map((r) => (
        <li key={r.text} className="flex items-center gap-3"><span aria-hidden className={cn("h-3 w-3 shrink-0 rounded-full", r.cls)} />{r.text}</li>
      ))}</ul>
    </section>
  );
}
