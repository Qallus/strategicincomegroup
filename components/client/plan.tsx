"use client";

import Link from "next/link";
import { ArrowRight, CalendarCheck, CheckCircle2 } from "lucide-react";
import { fmtDayYear } from "@/components/booking/format";
import { Button } from "@/components/ui/button";
import type { PlanPage } from "@/lib/client/types";
import { CONTACT, SOLUTIONS } from "@/lib/public-site/site-data";

const longDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

export function ClientPlanView({ plan, base = "/client" }: { plan: PlanPage | null; base?: string }) {
  const head = <div><h1 className="font-serif text-4xl">My Plan</h1><p className="mt-2 text-lg text-muted-foreground">Where you are, and what&rsquo;s next.</p></div>;
  if (!plan) return <div className="space-y-4">{head}<p className="sig-dash-card p-6 text-lg text-muted-foreground">My Plan is coming soon. Questions? Call <a className="font-semibold hover:underline" href={CONTACT.phoneHref}>{CONTACT.phone}</a>.</p></div>;
  const using = SOLUTIONS.filter((s) => plan.services.includes(s.href));
  return (
    <div className="space-y-8">
      {head}
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="sig-dash-card flex flex-col gap-3 p-5 sm:p-6">
          <h2 className="font-serif text-2xl">Next review</h2>
          <p className="flex items-start gap-3 text-lg"><CalendarCheck className="mt-1 h-5 w-5 shrink-0 text-gold" aria-hidden /> {plan.nextReview ? longDate(plan.nextReview) : "No date set yet."}</p>
          <p className="text-base text-muted-foreground">{plan.nextReview ? "This is about when we plan to meet next. It isn't booked yet." : "Book a meeting any time."}</p>
          <div className="mt-auto pt-2"><Button asChild className="h-12 text-base"><Link href={`${base}/appointments?book=1`}>Book a meeting</Link></Button></div>
        </section>
        <section className="sig-dash-card flex flex-col gap-3 p-5 sm:p-6">
          <h2 className="font-serif text-2xl">Your phase</h2>
          {plan.phaseInfo ? (
            <>
              <p className="text-lg"><span className="mr-2 font-serif text-2xl text-gold">{plan.phaseInfo.n}</span>{plan.phaseInfo.name}</p>
              <p className="text-base text-muted-foreground">{plan.phaseInfo.tagline}</p>
              <p className="mt-auto pt-2"><Link href={plan.phaseInfo.href} className="inline-flex items-center gap-2 text-base font-semibold hover:underline">About this phase <ArrowRight className="h-4 w-4" aria-hidden /></Link></p>
            </>
          ) : <p className="text-lg text-muted-foreground">Your planner will add this.</p>}
        </section>
      </div>
      <section className="space-y-3">
        <h2 className="font-serif text-2xl">Services you use</h2>
        {using.length ? (
          <ul className="sig-dash-card divide-y">{using.map((s) => <li key={s.href} className="flex items-center gap-3 px-5 py-4 text-lg"><CheckCircle2 className="h-5 w-5 shrink-0 text-gold" aria-hidden /><Link href={s.href} className="hover:underline">{s.title}</Link></li>)}</ul>
        ) : <p className="sig-dash-card p-6 text-lg text-muted-foreground">Nothing listed yet.</p>}
      </section>
      {plan.past.length ? (
        <section className="space-y-3">
          <h2 className="font-serif text-2xl">Past meetings</h2>
          <ul className="sig-dash-card divide-y">{plan.past.map((m) => <li key={m.id} className="px-5 py-4 text-base"><span className="block font-medium">{m.name} with {m.host}</span><span className="text-sm text-muted-foreground">{fmtDayYear(m.start, m.timezone)}</span></li>)}</ul>
        </section>
      ) : null}
    </div>
  );
}
