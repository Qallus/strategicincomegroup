"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CalendarDays, Check, Cloud, Loader2, Mail, RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useDashboardActionToken } from "@/components/layout/dashboard-action-token";
import { cn } from "@/lib/utils";
import type { CloudStatus } from "@/lib/cloud/types";

// Settings → Microsoft 365: one sign-in for Cloud files, Outlook calendar sync and Outlook mail.

const RETURN = "/dashboard/preferences";
const connectHref = `/api/microsoft/connect?returnTo=${encodeURIComponent(RETURN)}`;

export function MicrosoftConnectionCard() {
  const token = useDashboardActionToken();
  const [status, setStatus] = useState<CloudStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/cloud?action=status", { headers: { "x-sig-action-token": token }, cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "Couldn't load your Microsoft 365 connection.");
      setStatus(json as CloudStatus);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load your Microsoft 365 connection.");
    }
  }, [token]);

  useEffect(() => {
    // Coming back from Microsoft's sign-in page.
    const url = new URL(window.location.href);
    const err = url.searchParams.get("ms_error");
    if (err) setError(err);
    if (url.searchParams.get("ms_connected")) setNotice("Microsoft 365 connected. Your upcoming bookings are being added to your Outlook calendar.");
    if (err || url.searchParams.get("ms_connected")) {
      ["ms_error", "ms_connected"].forEach((k) => url.searchParams.delete(k));
      window.history.replaceState(null, "", url.toString());
    }
    void load();
  }, [load]);

  async function syncNow() {
    setSyncing(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/microsoft/calendar", {
        method: "POST",
        headers: { "content-type": "application/json", "x-sig-action-token": token },
        body: JSON.stringify({ action: "sync", actionToken: token }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "Sync failed.");
      const r = json as { total: number; created: number; updated: number; failed: number };
      setNotice(
        r.total === 0
          ? "You have no upcoming bookings to sync."
          : `Synced ${r.total} upcoming booking${r.total === 1 ? "" : "s"}: ${r.created} added, ${r.updated} updated${r.failed ? `, ${r.failed} failed` : ""}.`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sync failed.");
    } finally {
      setSyncing(false);
    }
  }

  const f = status?.features ?? { files: false, calendar: false, mail: false };
  const needsReconnect = Boolean(status?.connected && (!f.calendar || !f.mail || !f.files));

  return (
    <Card className="md:col-span-2">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Cloud className="h-4 w-4 text-primary" aria-hidden /> Microsoft 365
        </CardTitle>
        <CardDescription>
          One sign-in for your SharePoint and OneDrive files (Cloud), your Outlook calendar and your Outlook mail. The dashboard only sees what Microsoft 365
          already lets you see.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!status && !error ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Checking your connection…</p>
        ) : null}

        {status && !status.configured ? (
          <p className="text-sm text-muted-foreground">Microsoft 365 isn&apos;t set up for SIG yet. An admin adds it in Credentials → Microsoft 365.</p>
        ) : null}

        {status?.configured ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-sm">
                {status.connected ? (
                  <p>
                    <span className="mr-2 inline-block h-2 w-2 rounded-full bg-emerald-500" aria-hidden />
                    Connected as <span className="font-medium">{status.email ?? status.name}</span>
                  </p>
                ) : (
                  <p className="text-muted-foreground">Not connected.</p>
                )}
              </div>
              <Button asChild variant={status.connected && !needsReconnect ? "outline" : "default"} size="sm">
                <a href={connectHref}>{status.connected ? "Reconnect" : "Connect Microsoft 365"}</a>
              </Button>
            </div>

            {status.connected ? (
              <ul className="grid gap-2 sm:grid-cols-3">
                <Feature on={f.files} icon={Cloud} label="Files" detail="Cloud: SharePoint and OneDrive" href="/dashboard/cloud" />
                <Feature on={f.calendar} icon={CalendarDays} label="Calendar" detail="Bookings ↔ your Outlook calendar" />
                <Feature on={f.mail} icon={Mail} label="Mail" detail="Read and send from your mailbox" href="/dashboard/outlook" />
              </ul>
            ) : null}

            {needsReconnect ? (
              <p className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-900 dark:text-amber-200">
                Your sign-in is from before Outlook was added. Click <strong>Reconnect</strong> once to turn on calendar and mail.
              </p>
            ) : null}

            {status.connected && f.calendar ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border px-3 py-2.5">
                <p className="text-sm text-muted-foreground">
                  New, moved and cancelled bookings update your Outlook calendar on their own, and your busy time in Outlook blocks booking slots.
                </p>
                <Button size="sm" variant="outline" onClick={syncNow} disabled={syncing}>
                  {syncing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <RefreshCw className="h-4 w-4" aria-hidden />}
                  Sync my bookings now
                </Button>
              </div>
            ) : null}
          </>
        ) : null}

        {notice ? <p className="text-sm text-emerald-700 dark:text-emerald-400" role="status">{notice}</p> : null}
        {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
      </CardContent>
    </Card>
  );
}

function Feature({ on, icon: Icon, label, detail, href }: { on: boolean; icon: typeof Cloud; label: string; detail: string; href?: string }) {
  const body = (
    <>
      <span className="flex items-center gap-2 text-sm font-medium">
        <Icon className="h-4 w-4 text-primary" aria-hidden /> {label}
        {on ? <Check className="ml-auto h-4 w-4 text-emerald-600" aria-label="On" /> : <X className="ml-auto h-4 w-4 text-muted-foreground" aria-label="Off" />}
      </span>
      <span className="text-xs text-muted-foreground">{detail}</span>
    </>
  );
  const cls = cn("flex flex-col gap-1 rounded-md border px-3 py-2.5", !on && "opacity-60");
  return <li>{href && on ? <Link href={href} className={cn(cls, "transition-colors hover:bg-accent")}>{body}</Link> : <div className={cls}>{body}</div>}</li>;
}
