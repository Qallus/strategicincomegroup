"use client";

import * as React from "react";
import { ArrowLeft, Check, LayoutDashboard, Wand2 } from "lucide-react";
import { ResponsiveDialog } from "@/components/dashboard/responsive-panel";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ALWAYS_KEPT } from "@/lib/client/layout-rules";
import { widgetsFor } from "@/lib/dashboard/registry";
import type { DashboardLayout, DashboardViewer } from "@/lib/dashboard/types";
import { cn } from "@/lib/utils";

type Props = {
  open: boolean; onOpenChange: (v: boolean) => void; viewer: DashboardViewer; layout: DashboardLayout; locked: string[];
  onDefault: () => void; onCreate: (kinds: string[]) => void;
};

/** A client picks SIG's page or builds their own from the list of cards. */
export function ClientWizard({ open, onOpenChange, viewer, layout, locked, onDefault, onCreate }: Props) {
  const cards = React.useMemo(() => widgetsFor(viewer), [viewer]);
  const [step, setStep] = React.useState<"choose" | "cards">("choose");
  const [own, setOwn] = React.useState(false);
  const [picked, setPicked] = React.useState<Set<string>>(new Set());
  const start = React.useRef({ layout, locked });
  start.current = { layout, locked };
  React.useEffect(() => {
    if (!open) return;
    setStep("choose");
    setOwn(false);
    const now = start.current;
    setPicked(new Set([...now.locked, ALWAYS_KEPT, ...now.layout.rows.filter((r) => !r.hidden).flatMap((r) => r.widgets.filter((w) => !w.hidden).map((w) => w.kind))]));
  }, [open]);
  const toggle = (kind: string, on: boolean) => setPicked((s) => {
    const n = new Set(s);
    if (on) n.add(kind);
    else n.delete(kind);
    return n;
  });
  const finish = (run: () => void) => {
    run();
    onOpenChange(false);
  };
  const choices = [
    { own: false, icon: LayoutDashboard, title: "SIG's page", text: "The cards SIG picked for you. Your own changes are removed." },
    { own: true, icon: Wand2, title: "Build my own", text: "Pick the cards you want from a list." },
  ];
  return (
    <ResponsiveDialog
      open={open} onOpenChange={onOpenChange}
      title={step === "choose" ? "Choose your page" : "Pick your cards"}
      description={step === "choose" ? "You can change this any time." : "Check the cards you want to see. You can move and resize them later with Customize."}
      footer={step === "choose" ? (
        <div className="flex justify-end"><Button className="h-11 text-base" onClick={() => (own ? setStep("cards") : finish(onDefault))}>{own ? "Next" : "Use SIG's page"}</Button></div>
      ) : (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <span className="mr-auto text-sm text-muted-foreground">{picked.size} picked</span>
          <Button variant="outline" className="h-11" onClick={() => setStep("choose")}><ArrowLeft className="h-4 w-4" aria-hidden /> Back</Button>
          <Button className="h-11 text-base" disabled={!picked.size} onClick={() => finish(() => onCreate([...picked]))}><Check className="h-4 w-4" aria-hidden /> Make my page</Button>
        </div>
      )}
    >
      {step === "choose" ? (
        <div className="grid gap-3 sm:grid-cols-2" role="group" aria-label="Your page">
          {choices.map((c) => (
            <button key={c.title} type="button" aria-pressed={own === c.own} onClick={() => setOwn(c.own)} className={cn("relative flex flex-col items-start gap-3 rounded-2xl border p-5 text-left transition", own === c.own ? "border-brand-gold bg-brand-gold/10 ring-1 ring-brand-gold/40" : "border-border hover:border-brand-gold/40")}>
              <c.icon className="h-7 w-7 text-gold" aria-hidden />
              <span><span className="block text-lg font-semibold">{c.title}</span><span className="mt-1 block text-base text-muted-foreground">{c.text}</span></span>
              {own === c.own ? <Check className="absolute right-4 top-4 h-5 w-5 text-gold" aria-hidden /> : null}
            </button>
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setPicked(new Set(cards.map((c) => c.kind)))}>Pick all</Button>
            <Button variant="outline" size="sm" onClick={() => setPicked(new Set([...locked, ALWAYS_KEPT]))}>Clear all</Button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {cards.map((d) => {
              const keep = locked.includes(d.kind) || d.kind === ALWAYS_KEPT;
              const on = keep || picked.has(d.kind);
              return (
                <label key={d.kind} className={cn("flex items-start gap-3 rounded-xl border p-3 transition", keep ? "opacity-70" : "cursor-pointer", on ? "border-brand-gold/60 bg-brand-gold/[0.06]" : "border-border hover:border-brand-gold/40")}>
                  <Checkbox checked={on} disabled={keep} onCheckedChange={(v) => toggle(d.kind, v === true)} wrapperClassName="mt-1" />
                  <d.icon className="mt-1 h-5 w-5 shrink-0 text-gold" aria-hidden />
                  <span className="min-w-0"><span className="block text-base font-semibold">{d.title}</span><span className="block text-sm text-muted-foreground">{keep ? "Always on your page." : d.description}</span></span>
                </label>
              );
            })}
          </div>
        </div>
      )}
    </ResponsiveDialog>
  );
}
