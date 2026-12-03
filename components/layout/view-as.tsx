"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { Eye, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { VIEW_ROLES } from "@/lib/auth/view-role";
import { ROLES, ROLE_LABELS, type AppRole } from "@/lib/rbac/roles";
import { cn } from "@/lib/utils";

const ALL: AppRole[] = [ROLES.SUPER_ADMIN, ...VIEW_ROLES, ROLES.CLIENT];

// A full reload, so every menu, page and card is drawn again for the new role.
async function switchTo(role: AppRole) {
  const res = await fetch("/api/auth/view-role", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ role: role === ROLES.CLIENT ? ROLES.SUPER_ADMIN : role }) });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? "Couldn't switch. Please try again.");
  window.location.assign(role === ROLES.CLIENT ? "/client-preview" : "/dashboard");
}

function useSwitch() {
  const [pending, setPending] = useState<AppRole | null>(null);
  const [error, setError] = useState("");
  const go = async (role: AppRole) => {
    setPending(role);
    setError("");
    try {
      await switchTo(role);
    } catch (e) {
      setPending(null);
      setError((e as Error).message);
    }
  };
  return { pending, error, go };
}

/** Super Admins only. Opens on hover (mouse) or click. */
export function ViewAsMenu({ role }: { role: AppRole }) {
  const { pending, error, go } = useSwitch();
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const button = useRef<HTMLButtonElement>(null);
  const hover = {
    onPointerEnter: (e: React.PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      clearTimeout(timer.current);
      setOpen(true);
    },
    onPointerLeave: (e: React.PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setOpen(false), 250);
    },
  };
  return (
    <DropdownMenu open={open} onOpenChange={setOpen} modal={false}>
      {/* A mouse already opened it by hovering, so a mouse click must not close it again. */}
      <DropdownMenuTrigger asChild ref={button} {...hover} onPointerDown={(e) => { if (e.pointerType === "mouse" && open) e.preventDefault(); }}>
        <Button variant="ghost" size="icon" aria-label={`View the dashboard as another role. Now: ${ROLE_LABELS[role]}`} className={cn("h-9 w-9 shrink-0", role !== ROLES.SUPER_ADMIN && "bg-brand-gold/20")}>
          {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Eye className="h-4 w-4" />}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60" {...hover} onInteractOutside={(e) => { if (button.current?.contains(e.target as Node)) e.preventDefault(); }}>
        <DropdownMenuLabel>View the dashboard as</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup value={pending ?? role} onValueChange={(r) => { if (r !== role && !pending) void go(r as AppRole); }}>
          {ALL.map((r) => <DropdownMenuRadioItem key={r} value={r} className="min-h-10">{ROLE_LABELS[r]}{r === ROLES.SUPER_ADMIN ? <span className="ml-auto pl-3 text-xs opacity-70">You</span> : null}</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
        {error ? <p role="alert" className="px-2 py-1.5 text-sm text-destructive">{error}</p> : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Goes inside the page's sticky header, so it stays in view. */
export function ViewAsBanner({ role, children }: { role: AppRole; children?: React.ReactNode }) {
  const { pending, error, go } = useSwitch();
  return (
    <div role="status" className="border-t border-brand-gold/40 bg-brand-gold/15">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 sm:px-6 lg:px-8">
        <p className="min-w-0 flex-1 basis-52 text-pretty text-sm"><Eye className="mr-1.5 inline h-4 w-4 align-[-3px] text-gold" aria-hidden /><strong>Preview mode.</strong> Viewing as <strong>{ROLE_LABELS[role]}</strong>. {children ?? "Look only: saves and sends are off."}</p>
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        <Button size="sm" variant="outline" className="shrink-0" disabled={Boolean(pending)} onClick={() => void go(ROLES.SUPER_ADMIN)}>{pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} Back to Super Admin</Button>
      </div>
    </div>
  );
}

export const RealClientLink = () => <Link href="/dashboard/client-portal" className="font-medium underline">Pick a real client</Link>;
