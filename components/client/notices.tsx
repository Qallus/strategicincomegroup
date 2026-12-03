"use client";

import Link from "next/link";
import { useEffect } from "react";
import { Bell } from "lucide-react";
import type { ClientNotice } from "@/lib/client/types";
import { cn } from "@/lib/utils";
import { COUNTS_CHANGED } from "./counts";
import { clientPost } from "./questions";

export function ClientNotices({ notices }: { notices: ClientNotice[] }) {
  const unread = notices.some((n) => !n.read);
  useEffect(() => {
    if (unread) void clientPost("/api/client/notifications", { action: "read" }).then(() => window.dispatchEvent(new Event(COUNTS_CHANGED))).catch(() => {});
  }, [unread]);
  return (
    <div className="space-y-6">
      <div><h1 className="font-serif text-4xl">Notifications</h1><p className="mt-2 text-lg text-muted-foreground">What&rsquo;s new for you.</p></div>
      {notices.length ? (
        <ul className="sig-dash-card divide-y">{notices.map((n) => (
          <li key={n.id}><Link href={n.href} className="flex items-center gap-4 px-5 py-4 hover:underline">
            <Bell className={cn("h-5 w-5 shrink-0", n.read ? "text-muted-foreground" : "text-gold")} aria-hidden />
            <span><span className={cn("block text-lg", !n.read && "font-semibold")}>{n.title}{n.read ? null : <span className="sr-only"> (new)</span>}</span><span className="text-sm text-muted-foreground">{new Date(n.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Phoenix" })}</span></span>
          </Link></li>
        ))}</ul>
      ) : <p className="sig-dash-card p-6 text-lg text-muted-foreground">Nothing new right now.</p>}
    </div>
  );
}
