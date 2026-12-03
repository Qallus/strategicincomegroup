"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { AuthMessage } from "@/components/auth/auth-shell";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";

export function AcceptTerms({ version }: { version: number }) {
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function go() {
    setBusy(true);
    const res = await fetch("/api/client/terms", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version }) }).catch(() => null);
    if (res?.ok) return window.location.assign("/client");
    setError((await res?.json().catch(() => null))?.error ?? "Please try again.");
    setBusy(false);
  }
  return (
    <div className="space-y-4">
      <label htmlFor="agree" className="flex items-start gap-3 text-base">
        <Checkbox id="agree" checked={agree} onCheckedChange={(v) => setAgree(v === true)} className="mt-1 h-5 w-5" />
        I have read and agree to these terms.
      </label>
      {error ? <AuthMessage tone="error">{error}</AuthMessage> : null}
      <Button disabled={!agree || busy} onClick={go} className="h-12 w-full text-base">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Open my portal</Button>
    </div>
  );
}
