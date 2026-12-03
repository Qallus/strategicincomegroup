"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

export function CancelButton({ token }: { token: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function cancel() {
    setBusy(true);
    setError("");
    const res = await fetch("/api/events/cancel", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }) }).catch(() => null);
    if (res?.ok) return router.refresh();
    setError((await res?.json().catch(() => null))?.message ?? "That didn't work. Please try again.");
    setBusy(false);
  }
  return (
    <div className="mt-6 space-y-3">
      {error ? <p role="alert" className="text-destructive">{error}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button className="h-12 text-base" disabled={busy} onClick={cancel}>{busy ? <Loader2 className="h-5 w-5 animate-spin" /> : null} Yes, cancel my spot</Button>
        <Button asChild variant="outline" className="h-12 text-base"><Link href="/events">Keep my spot</Link></Button>
      </div>
    </div>
  );
}
