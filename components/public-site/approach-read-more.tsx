"use client";

import { ArrowRight, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

/** Homepage "Our approach": the full introduction in a modal, with a call to get started. */
export function ApproachReadMore() {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button type="button" className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline">
          Read more <ArrowRight className="h-4 w-4" aria-hidden />
        </button>
      </DialogTrigger>
      <DialogContent className="max-w-xl p-8">
        <DialogHeader className="text-left">
          <p className="flex items-center gap-3 text-xs font-semibold uppercase tracking-[0.2em] text-gold">
            <span className="h-px w-8 bg-current opacity-70" aria-hidden /> Our approach
          </p>
          <DialogTitle className="pt-2 font-serif text-3xl font-normal tracking-tight">The Three Phases of Wealth</DialogTitle>
          <DialogDescription className="sr-only">How Strategic Income Group plans with you.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 leading-relaxed text-muted-foreground">
          <p>
            Our comprehensive, proactive approach ensures we address your financial goals and objectives, using the most efficient methods
            available.
          </p>
          <p>
            Strategic Income Group not only has the expertise to offer financial advice, but it has services to help facilitate the appropriate
            actions we recommend to our clients. We’ll construct a plan to help you achieve your goals utilizing one or several of our core services
            to keep you on track toward a meaningful and purpose-driven financial future.
          </p>
        </div>
        <div className="pt-2">
          <Button asChild size="lg">
            <a href="tel:+14804667070" aria-label="Get Started: call (480) 466-7070">
              <Phone className="h-4 w-4" aria-hidden /> Get Started · (480) 466-7070
            </a>
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
