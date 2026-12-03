"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BookOpen, CalendarCheck, Home, LogOut, Phone, Users, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { CLIENT_PAGES } from "@/lib/client/widgets";
import { CONTACT } from "@/lib/public-site/site-data";
import { cn } from "@/lib/utils";

const ICONS: Record<string, LucideIcon> = { team: Users, resources: BookOpen };

/** The client portal frame: same look as the team dashboard, with a short menu. */
export function ClientShell({ name, pagesOff, menu, children }: { name: string; pagesOff: string[]; menu: boolean; children: React.ReactNode }) {
  const path = usePathname();
  const items = [{ href: "/client", label: "Overview", icon: Home }, ...CLIENT_PAGES.filter((p) => !pagesOff.includes(p.id)).map((p) => ({ href: p.href, label: p.label, icon: ICONS[p.id] }))];
  const on = (href: string) => (href === "/client" ? path === href : path === href || path.startsWith(`${href}/`));
  const logo = (cls: string) => (
    <Link href="/client" aria-label="Overview">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/sig-logo.png" alt="Strategic Income Group" className={cn(cls, "w-auto object-contain dark:hidden")} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/sig-logo-white.png" alt="Strategic Income Group" className={cn(cls, "hidden w-auto object-contain dark:block")} />
    </Link>
  );
  return (
    <div className="min-h-screen bg-background">
      {menu ? (
        <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col border-r bg-card lg:flex">
          <div className="flex h-20 items-center border-b px-6">{logo("h-10")}</div>
          <nav aria-label="Main" className="flex-1 space-y-1 overflow-y-auto p-3">
            {items.map((i) => (
              <Link key={i.href} href={i.href} aria-current={on(i.href) ? "page" : undefined} className={cn("flex h-12 items-center gap-3 rounded-md px-3 text-base font-medium transition-colors", on(i.href) ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-accent hover:text-accent-foreground")}>
                <i.icon className="h-5 w-5" aria-hidden /> {i.label}
              </Link>
            ))}
          </nav>
          <div className="space-y-2 border-t p-4 text-sm">
            <p className="text-muted-foreground">Need help?</p>
            <a href={CONTACT.phoneHref} className="flex items-center gap-2 text-base font-semibold hover:underline"><Phone className="h-4 w-4" aria-hidden /> {CONTACT.phone}</a>
          </div>
        </aside>
      ) : null}
      <div className={menu ? "lg:pl-64" : ""}>
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b bg-background/95 px-4 backdrop-blur sm:px-6 lg:px-8">
          <span className={menu ? "lg:hidden" : ""}>{logo("h-7")}</span>
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden text-base font-medium sm:block">{name}</span>
            <ThemeToggle />
            <form action="/auth/logout" method="post"><Button type="submit" variant="outline" className="h-10"><LogOut className="h-4 w-4" aria-hidden /> Sign out</Button></form>
          </div>
        </header>
        <main className={cn("mx-auto w-full max-w-7xl overflow-x-clip px-4 pt-6 sm:px-6 lg:px-8", menu ? "pb-28 lg:pb-10" : "pb-10")}>{children}</main>
      </div>
      {menu ? (
        <nav aria-label="Quick navigation" className="fixed inset-x-0 bottom-0 z-40 flex border-t bg-card/95 backdrop-blur lg:hidden" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
          {[...items, { href: "/book", label: "Book", icon: CalendarCheck }].map((i) => (
            <Link key={i.href} href={i.href} aria-current={on(i.href) ? "page" : undefined} className={cn("flex min-h-16 flex-1 flex-col items-center justify-center gap-1 text-xs font-medium", on(i.href) ? "text-primary" : "text-muted-foreground")}>
              <i.icon className="h-5 w-5" aria-hidden /> {i.label}
            </Link>
          ))}
        </nav>
      ) : null}
    </div>
  );
}
