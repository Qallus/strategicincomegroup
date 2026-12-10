"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { useDashboardActionToken } from "@/components/layout/dashboard-action-token";
import { Button } from "@/components/ui/button";
import { Err, msg } from "./portal-dialogs";

/** Super Admins: the firm's activity type names and the field names in Redtail's activity replies. No client details. */
export function RedtailCheck() {
  const token = useDashboardActionToken();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [copied, setCopied] = useState(false);
  return (
    <section className="mt-8 max-w-2xl space-y-3 rounded-md border p-4">
      <div><p className="font-semibold">Redtail activities</p><p className="text-sm text-muted-foreground">Lists the field names Redtail Development sends for activities. No client details are shown or saved.</p></div>
      {error ? <Err>{error}</Err> : null}
      {text ? <pre tabIndex={0} aria-label="Redtail fields" className="max-h-72 overflow-auto rounded-md bg-muted p-3 text-xs">{text}</pre> : null}
      <div className="flex gap-2">
        <Button variant="outline" disabled={busy} onClick={async () => {
          setBusy(true);
          setError("");
          setCopied(false);
          try {
            const res = await fetch("/api/admin/redtail/fields", { headers: { "x-sig-action-token": token }, cache: "no-store" });
            const json = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(json.error ?? "That didn't work.");
            setText(JSON.stringify({ activityTypes: json.activityTypes, replies: json.replies }, null, 2));
          } catch (e) {
            setError(msg(e));
          }
          setBusy(false);
        }}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Check Redtail</Button>
        {text ? <Button variant="outline" onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true)).catch(() => setError("Couldn't copy. Select the text instead."))}>{copied ? "Copied" : "Copy"}</Button> : null}
      </div>
    </section>
  );
}
