"use client";

import Link from "next/link";
import { ArrowLeft, Eye } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Read-only: nothing inside can be clicked, so a preview can never act for the client. */
export function PreviewFrame({ name, children }: { name: string; children: React.ReactNode }) {
  const stop = (e: React.SyntheticEvent) => { e.preventDefault(); e.stopPropagation(); };
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-brand-gold/50 bg-brand-gold/10 px-4 py-3 text-sm">
        <Eye className="h-4 w-4" aria-hidden />
        <span className="mr-auto"><strong>Preview of {name}&rsquo;s page.</strong> Read-only. Opening it was added to their activity.</span>
        <Button asChild size="sm" variant="outline"><Link href="/dashboard/client-portal"><ArrowLeft className="h-4 w-4" /> Exit preview</Link></Button>
      </div>
      <div onClickCapture={stop} onSubmitCapture={stop}>{children}</div>
    </div>
  );
}
