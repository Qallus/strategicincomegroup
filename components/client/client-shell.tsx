"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Bell, Home, LogOut, MoreHorizontal, Phone, Settings } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { CLIENT_PAGES } from "@/lib/client/widgets";
import { CONTACT } from "@/lib/public-site/site-data";
import { cn } from "@/lib/utils";
import { COUNTS_CHANGED } from "./counts";
import { ClientPhoto } from "./photo";
import { PAGE_ICONS } from "./features";

/** The client portal frame: same look as the team dashboard, with a short menu. */
export function ClientShell({ name, pagesOff, menu, base = "/client", photo = null, tools, banner, children }: { name: string; pagesOff: string[]; menu: boolean; base?: string; photo?: string | null; tools?: React.ReactNode; banner?: React.ReactNode; children: React.ReactNode }) {
  const path = usePathname();
  const items = [{ href: base, label: "Overview", icon: Home }, ...CLIENT_PAGES.filter((p) => !pagesOff.includes(p.id)).map((p) => ({ href: p.href.replace("/client", base), label: p.label, icon: PAGE_ICONS[p.id] })), { href: `${base}/settings`, label: "Settings", icon: Settings }];
  const [more, setMore] = useState(false);
  const [counts, setCounts] = useState({ unread: 0, messages: 0 });
  const live = menu && !banner;
  // Checked on each page change, and when a page marks something read. Never on a timer: that would keep a login alive.
  useEffect(() => {
    if (!live) return;
    let on = true;
    const get = () => fetch("/api/client/notifications", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((c) => { if (on && c) setCounts(c); }).catch(() => {});
    void get();
    window.addEventListener(COUNTS_CHANGED, get);
    return () => {
      on = false;
      window.removeEventListener(COUNTS_CHANGED, get);
    };
  }, [live, path]);
  const waiting = (href: string) => (href.endsWith("/messages") ? counts.messages : 0);
  const bar = items.slice(0, 4).map((i) => (i.label === "Appointments" ? { ...i, label: "Book" } : i));
  const rest = items.slice(4);
  const tab = (active: boolean) => cn("flex min-h-16 flex-1 flex-col items-center justify-center gap-1 text-xs font-medium", active ? "text-primary" : "text-muted-foreground");
  const on = (href: string) => (href === base ? path === href : path === href || path.startsWith(`${href}/`));
  const logo = (cls: string) => (
    <Link href={base} aria-label="Overview">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/sig-logo.png" alt="Strategic Income Group" className={cn(cls, "w-auto object-contain dark:hidden")} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/sig-logo-white.png" alt="Strategic Income Group" className={cn(cls, "hidden w-auto object-contain dark:block")} />
    </Link>
  );
  return (
    <div className="min-h-screen bg-background">
      {menu ? (
        <aside className="fixed inset-y-0 left-0 z-40 hidden w-72 flex-col border-r bg-card lg:flex">
          <div className="flex h-20 items-center border-b px-6">{logo("h-10")}</div>
          <nav aria-label="Main" className="flex-1 space-y-1 overflow-y-auto p-3">
            {items.map((i) => (
              <Link key={i.href} href={i.href} aria-current={on(i.href) ? "page" : undefined} className={cn("flex h-12 items-center gap-3 rounded-md px-3 text-base font-medium transition-colors", on(i.href) ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-accent hover:text-accent-foreground")}>
                <i.icon className="h-5 w-5" aria-hidden /> {i.label}
                {waiting(i.href) ? <span className="ml-auto rounded-full bg-destructive px-2 text-xs font-bold text-destructive-foreground"><span className="sr-only">New: </span>{waiting(i.href)}</span> : null}
              </Link>
            ))}
          </nav>
          <div className="space-y-2 border-t p-4 text-sm">
            <p className="text-muted-foreground">Need help?</p>
            <a href={CONTACT.phoneHref} className="flex items-center gap-2 text-base font-semibold hover:underline"><Phone className="h-4 w-4" aria-hidden /> {CONTACT.phone}</a>
          </div>
        </aside>
      ) : null}
      <div className={menu ? "lg:pl-72" : ""}>
        <header className="sticky top-0 z-20 border-b bg-background/95 backdrop-blur">
          <div className="flex h-16 items-center gap-3 px-4 sm:px-6 lg:px-8">
          <span className={menu ? "lg:hidden" : ""}>{logo("h-7")}</span>
          <div className="ml-auto flex items-center gap-1 sm:gap-2">
            {menu ? <Link href={`${base}/profile`} aria-label="Your profile" className="flex min-h-10 items-center gap-2 text-base font-medium hover:underline"><ClientPhoto src={photo} name={name} className="h-9 w-9 text-sm" /><span className="hidden sm:block">{name}</span></Link> : <span className="hidden text-base font-medium sm:block">{name}</span>}
            {tools}
            {live ? <>
              <Button asChild variant="ghost" size="icon" className="relative h-10 w-10"><Link href="/client/notifications" aria-label={counts.unread ? `Notifications, ${counts.unread} new` : "Notifications"}><Bell className="h-5 w-5" />{counts.unread ? <span className="absolute right-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold text-destructive-foreground" aria-hidden>{counts.unread > 99 ? "99+" : counts.unread}</span> : null}</Link></Button>
              <Button asChild variant="ghost" size="icon" className="h-10 w-10"><Link href="/client/settings" aria-label="Settings"><Settings className="h-5 w-5" /></Link></Button>
            </> : null}
            <ThemeToggle />
            {banner ? null : <form action="/auth/logout" method="post"><Button type="submit" variant="outline" className="h-10"><LogOut className="h-4 w-4" aria-hidden /> <span className="sr-only sm:not-sr-only">Sign out</span></Button></form>}
          </div>
          </div>
          {banner}
        </header>
        <main className={cn("w-full overflow-x-clip px-4 pt-6 sm:px-6 lg:px-8", menu ? "pb-28 lg:pb-10" : "mx-auto max-w-7xl pb-10")}>{children}</main>
      </div>
      {menu ? (
        <nav aria-label="Quick navigation" className="fixed inset-x-0 bottom-0 z-40 flex border-t bg-card/95 backdrop-blur lg:hidden" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
          {bar.map((i) => (
            <Link key={i.href} href={i.href} aria-current={on(i.href) ? "page" : undefined} className={cn(tab(on(i.href)), "relative")}><i.icon className="h-5 w-5" aria-hidden /> {i.label}{waiting(i.href) ? <span className="absolute right-1/4 top-2 h-2.5 w-2.5 rounded-full bg-destructive"><span className="sr-only">New messages</span></span> : null}</Link>
          ))}
          {rest.length ? (
            <Sheet open={more} onOpenChange={setMore}>
              <SheetTrigger className={tab(rest.some((i) => on(i.href)))}><MoreHorizontal className="h-5 w-5" aria-hidden /> More</SheetTrigger>
              <SheetContent side="bottom" className="rounded-t-2xl">
                <SheetHeader className="text-left"><SheetTitle>More</SheetTitle></SheetHeader>
                <div className="mt-3 space-y-1">{rest.map((i) => <Link key={i.href} href={i.href} onClick={() => setMore(false)} className="flex h-14 items-center gap-3 rounded-md px-3 text-lg font-medium hover:bg-accent hover:text-accent-foreground"><i.icon className="h-5 w-5" aria-hidden /> {i.label}</Link>)}</div>
              </SheetContent>
            </Sheet>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}
