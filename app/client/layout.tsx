import type { Metadata } from "next";
import { IdleSignOut } from "@/components/client/idle-sign-out";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { IDLE_MINUTES } from "@/lib/client/access";
import { requireClientPage } from "@/lib/client/guard";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Client Portal", robots: { index: false } };

export default async function ClientLayout({ children }: { children: React.ReactNode }) {
  await requireClientPage("/client", { beforeTerms: true });
  return (
    <div className="min-h-screen bg-background">
      <IdleSignOut minutes={IDLE_MINUTES} />
      <header className="border-b bg-card">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-3 px-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/sig-logo.png" alt="Strategic Income Group" className="h-8 w-auto dark:hidden" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/sig-logo-white.png" alt="" aria-hidden className="hidden h-8 w-auto dark:block" />
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <form action="/auth/logout" method="post"><Button type="submit" variant="outline">Sign out</Button></form>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-8">{children}</main>
    </div>
  );
}
