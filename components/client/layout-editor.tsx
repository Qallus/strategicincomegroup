"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { DashboardCanvas } from "@/components/dashboard/dashboard-canvas";
import { useDashboardActionToken } from "@/components/layout/dashboard-action-token";
import { Button } from "@/components/ui/button";
import { clientViewer } from "@/lib/client/layout-rules";
import type { ResolvedLayout } from "@/lib/client/layouts";
import type { WidgetDataResult } from "@/lib/dashboard/types";

export function LayoutEditor({ id, name, start, hasOwn, seed }: { id: string | null; name: string | null; start: ResolvedLayout; hasOwn: boolean; seed: Record<string, WidgetDataResult> }) {
  const token = useDashboardActionToken();
  const [own, setOwn] = useState(hasOwn);
  const [note, setNote] = useState("");
  const removeOwn = async () => {
    const r = await fetch("/api/admin/client-portal", {
      method: "POST",
      headers: { "content-type": "application/json", "x-sig-action-token": token },
      body: JSON.stringify({ action: "layout_clear_own", id, actionToken: token }),
    }).catch(() => null);
    if (r?.ok) setOwn(false);
    setNote(r?.ok ? "" : "That didn't work. Please try again.");
  };
  return (
    <div className="space-y-5">
      <Button asChild variant="ghost" size="sm"><Link href="/dashboard/client-portal"><ArrowLeft className="h-4 w-4" /> Client Portal</Link></Button>
      <p className="text-sm text-muted-foreground">
        {id ? "This page is for one client." : "Every client starts with this page."} Lock a card to keep it on the client&rsquo;s page. Team cards show sample names.
      </p>
      {own ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-gold/50 bg-brand-gold/10 px-4 py-3 text-sm">
          <span>This client made their own changes, so they see theirs instead of this one.</span>
          <Button size="sm" variant="outline" onClick={removeOwn}>Remove their changes</Button>
        </div>
      ) : null}
      {note ? <p role="alert" className="text-sm text-destructive">{note}</p> : null}
      <DashboardCanvas
        viewer={clientViewer()}
        initialPrefs={{ layout: start.layout, whatsNewDismissed: [], getStartedDismissed: true, customized: true }}
        seed={seed}
        client={{
          mode: "edit", layoutUrl: `/api/admin/client-portal/layout${id ? `?id=${id}` : ""}`, dataUrl: null, version: start.version, locked: start.locked,
          heading: name ? `${name}'s page` : "Default client page",
          resetLabel: id ? "Use the SIG default" : "Use the built-in page",
          resetText: id ? "The page made for this client is removed. They go back to SIG's default." : "SIG's saved default is removed.",
        }}
      />
    </div>
  );
}
