"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useDashboardActionToken } from "@/components/layout/dashboard-action-token";
import { cn } from "@/lib/utils";

type Run = {
  id: string;
  mode: "full" | "incremental";
  status: "running" | "success" | "error";
  started_at: string;
  finished_at: string | null;
  fetched: number;
  created: number;
  updated: number;
  linked: number;
  unchanged: number;
  archived: number;
  error: string | null;
};
type Status = { connected: boolean; environment: "development" | "production"; linkedContacts: number; runs: Run[] };

const ENV_LABEL = { development: "Development (review)", production: "Production" } as const;

function ago(iso: string) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(iso).toLocaleString();
}

function summary(r: Run) {
  const parts = [
    r.created && `${r.created} new`,
    r.updated && `${r.updated} updated`,
    r.linked && `${r.linked} linked by email`,
    r.archived && `${r.archived} archived`,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : r.fetched ? "No changes" : "Nothing new in Redtail";
}

/**
 * Redtail → SIG contact sync status on the Contacts page: active environment, linked
 * contacts, the last run, and Sync now / Full resync. Hidden until Redtail is connected.
 */
export function RedtailSyncPanel({ onSynced }: { onSynced?: () => void }) {
  const actionToken = useDashboardActionToken();
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState<"incremental" | "full" | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/redtail/sync", { headers: { "x-sig-action-token": actionToken } }).catch(() => null);
    if (res?.ok) setStatus(await res.json());
  }, [actionToken]);

  useEffect(() => {
    void load();
  }, [load]);

  async function run(mode: "incremental" | "full") {
    setBusy(mode);
    setMessage(null);
    const res = await fetch(`/api/admin/redtail/sync?mode=${mode}`, { method: "POST", headers: { "x-sig-action-token": actionToken } }).catch(() => null);
    const data = await res?.json().catch(() => ({}));
    setBusy(null);
    if (res?.ok && data?.ok) {
      const c = data.counts ?? {};
      setMessage({ ok: true, text: `Synced ${c.fetched ?? 0} Redtail contact${c.fetched === 1 ? "" : "s"}: ${c.created ?? 0} new, ${c.updated ?? 0} updated, ${c.linked ?? 0} linked, ${c.unchanged ?? 0} unchanged.` });
      onSynced?.();
    } else {
      setMessage({ ok: false, text: data?.error ?? "The sync didn't finish. Try again in a minute." });
    }
    void load();
  }

  if (!status?.connected) return null;
  const last = status.runs[0];

  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
            Redtail sync
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                status.environment === "production" ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : "bg-amber-500/15 text-amber-800 dark:text-amber-300",
              )}
            >
              {ENV_LABEL[status.environment]}
            </span>
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {status.linkedContacts.toLocaleString()} contact{status.linkedContacts === 1 ? "" : "s"} linked to Redtail · read-only, Redtail is the source of truth
            {last ? (
              <>
                {" · "}
                last run {ago(last.started_at)}:{" "}
                {last.status === "error" ? (
                  <span className="text-destructive">failed</span>
                ) : last.status === "running" ? (
                  "running…"
                ) : (
                  summary(last)
                )}
              </>
            ) : (
              " · not synced yet"
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="ghost" className="h-9" disabled={Boolean(busy)} onClick={() => void run("full")} title="Re-read every Redtail contact">
            {busy === "full" ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Full resync
          </Button>
          <Button size="sm" className="h-9" disabled={Boolean(busy)} onClick={() => void run(last ? "incremental" : "full")}>
            {busy && busy !== "full" ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Sync now
          </Button>
        </div>
      </div>
      {message ? (
        <p className={cn("mt-3 flex items-start gap-2 rounded-md p-2.5 text-xs", message.ok ? "bg-emerald-500/10 text-emerald-800 dark:text-emerald-300" : "bg-destructive/10 text-destructive")}>
          {message.ok ? <CheckCircle2 className="mt-px h-3.5 w-3.5 shrink-0" /> : <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />}
          {message.text}
        </p>
      ) : last?.status === "error" && last.error ? (
        <p className="mt-3 flex items-start gap-2 rounded-md bg-destructive/10 p-2.5 text-xs text-destructive">
          <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" /> Last run failed: {last.error}
        </p>
      ) : null}
    </div>
  );
}
