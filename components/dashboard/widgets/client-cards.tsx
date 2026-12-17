"use client";

import Link from "next/link";
import { BookOpen, CalendarCheck, CalendarClock, CalendarDays, Mail, Phone } from "lucide-react";
import { ApprovalChip } from "@/components/client/approval-chip";
import { Button } from "@/components/ui/button";
import { makeRequest } from "@/lib/dashboard/requests";
import { categoryLabel } from "@/lib/client/files";
import type { ArticleCard, ClientTask, DocCard, EventCard, MessageCard, MeetingCard, ReviewCard, TeamCard } from "@/lib/client/types";
import { CONTACT, OFFICES, PHASES } from "@/lib/public-site/site-data";
import { useWidgetData } from "../use-widget-data";
import { WidgetEmpty, WidgetError, WidgetShell, WidgetSkeleton, type WidgetProps } from "./shell";

// Cards for the client portal. Larger text than the team cards, and no background refresh:
// a page left open must not keep a login alive.
function useCard<T>(key: string | undefined) {
  return useWidgetData<T>(key ? makeRequest(key) : null, { refreshMs: 0 });
}

function Body<T>({ d, children }: { d: ReturnType<typeof useCard<T>>; children: (data: T) => React.ReactNode }) {
  if (d.error) return <WidgetError error={d.error} status={d.status} onRetry={d.refresh} />;
  if (d.data === undefined) return <WidgetSkeleton />;
  return <>{children(d.data)}</>;
}

const BOOK = "/client/appointments?book=1";
const ROLE = { planner: "Your planner", csa: "Your client service associate" };

function Person({ t, actions }: { t: TeamCard; actions?: boolean }) {
  return (
    <div className="flex items-center gap-4">
      {t.photo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={t.photo} alt="" className="h-20 w-20 shrink-0 rounded-full object-cover object-top" />
      ) : <span className="flex h-20 w-20 shrink-0 items-center justify-center rounded-full bg-muted font-serif text-2xl" aria-hidden>{t.name.charAt(0)}</span>}
      <div className="min-w-0">
        <p className="text-sm text-muted-foreground">{ROLE[t.role]}</p>
        <p className="text-lg font-semibold leading-snug">{t.name}</p>
        {t.title ? <p className="text-sm text-muted-foreground">{t.title}</p> : null}
        {actions ? <Button asChild className="mt-3 h-11 text-base"><Link href={BOOK}>Book a meeting</Link></Button> : null}
      </div>
    </div>
  );
}

function Team({ def, plannerOnly }: WidgetProps & { plannerOnly?: boolean }) {
  const d = useCard<TeamCard[]>(def.dataKey);
  return (
    <WidgetShell icon={def.icon} title={def.title} href="/client/team" hrefLabel="More">
      <Body d={d}>{(all) => {
        const team = plannerOnly ? all.filter((t) => t.role === "planner") : all;
        return team.length ? <div className="space-y-5 pt-1">{team.map((t) => <Person key={t.role} t={t} actions={plannerOnly} />)}</div>
          : <WidgetEmpty icon={def.icon}><span className="text-base">We&rsquo;re setting this up. Call us any time.</span></WidgetEmpty>;
      }}</Body>
    </WidgetShell>
  );
}

function Actions({ def }: WidgetProps) {
  return (
    <WidgetShell icon={def.icon} title={def.title}>
      <div className="grid gap-2 pt-1">
        <Button asChild className="h-12 justify-start text-base"><Link href={BOOK}><CalendarCheck className="h-5 w-5" /> Book a meeting</Link></Button>
        <Button asChild variant="outline" className="h-12 justify-start text-base"><a href={CONTACT.phoneHref}><Phone className="h-5 w-5" /> Call SIG</a></Button>
        <Button asChild variant="outline" className="h-12 justify-start text-base"><a href={`mailto:${CONTACT.email}`}><Mail className="h-5 w-5" /> Email SIG</a></Button>
        <p className="text-sm text-muted-foreground">Please don&rsquo;t email account numbers or tax forms.</p>
      </div>
    </WidgetShell>
  );
}

function Meeting({ def }: WidgetProps) {
  const d = useCard<MeetingCard | null>(def.dataKey);
  return (
    <WidgetShell icon={CalendarClock} title={def.title} href="/client/appointments" hrefLabel="All">
      <Body d={d}>{(m) => m ? (
        <div className="space-y-1 pt-1 text-base">
          <ApprovalChip m={m} className="mb-1" />
          <p className="font-serif text-2xl leading-snug">{new Date(m.start).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: m.timezone })}</p>
          <p className="text-lg font-semibold">{new Date(m.start).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: m.timezone, timeZoneName: "short" })}</p>
          <p>{m.name} with {m.host}</p>
          <p className="text-sm text-muted-foreground">{m.where}</p>
          {m.status === "pending" ? <p className="text-sm text-muted-foreground">Not confirmed until your planner approves it.</p> : null}
        </div>
      ) : (
        <div className="space-y-3 pt-1"><p className="text-base text-muted-foreground">No meeting booked yet.</p><Button asChild className="h-11 text-base"><Link href={BOOK}>Book a meeting</Link></Button></div>
      )}</Body>
    </WidgetShell>
  );
}

function Review({ def }: WidgetProps) {
  const d = useCard<ReviewCard>(def.dataKey);
  return (
    <WidgetShell icon={def.icon} title={def.title} href="/client/plan" hrefLabel="My Plan">
      <Body d={d}>{(r) => (
        <div className="space-y-3 pt-1">
          <p className="text-lg font-medium">{r.next ? new Date(`${r.next}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }) : "No date set yet."}</p>
          <Button asChild variant="outline" className="h-11 text-base"><Link href={BOOK}>Book a meeting</Link></Button>
        </div>
      )}</Body>
    </WidgetShell>
  );
}

function Messages({ def }: WidgetProps) {
  const d = useCard<MessageCard>(def.dataKey);
  return (
    <WidgetShell icon={def.icon} title={def.title} href="/client/messages" hrefLabel="Open">
      <Body d={d}>{(m) => (
        <div className="space-y-3 pt-1">
          {m.unread ? <p className="text-base font-semibold">{m.unread === 1 ? "1 new message" : `${m.unread} new messages`}</p> : null}
          {m.last ? <Link href="/client/messages" className="block hover:underline"><span className="block text-sm text-muted-foreground">{m.last.name}</span><span className="line-clamp-3 break-words text-base">{m.last.body}</span></Link> : <p className="text-base text-muted-foreground">No messages yet.</p>}
          <Button asChild variant="outline" className="h-11 text-base"><Link href="/client/messages">Write a message</Link></Button>
        </div>
      )}</Body>
    </WidgetShell>
  );
}

function Tasks({ def }: WidgetProps) {
  const d = useCard<ClientTask[]>(def.dataKey);
  const when = (due: string) => new Date(`${due}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return (
    <WidgetShell icon={def.icon} title={def.title} href="/client/tasks" hrefLabel="All">
      <Body d={d}>{(list) => list.length ? (
        <ul className="divide-y">{list.map((t) => (
          <li key={t.id}><Link href="/client/tasks" className="block py-3 hover:underline"><span className="block text-base font-medium">{t.title}</span>{t.due ? <span className="text-sm text-muted-foreground">Due {when(t.due)}</span> : null}</Link></li>
        ))}</ul>
      ) : <WidgetEmpty icon={def.icon}><span className="text-base">You&rsquo;re all caught up.</span></WidgetEmpty>}</Body>
    </WidgetShell>
  );
}

function Documents({ def }: WidgetProps) {
  const d = useCard<DocCard[]>(def.dataKey);
  return (
    <WidgetShell icon={def.icon} title={def.title} href="/client/documents" hrefLabel="All">
      <Body d={d}>{(list) => list.length ? (
        <ul className="divide-y">{list.map((f) => (
          <li key={f.id}><Link href="/client/documents" className="block py-3 hover:underline"><span className="block break-words text-base font-medium">{f.title}{f.isNew ? <span className="ml-2 inline-block rounded-full bg-brand-gold/20 px-2 py-0.5 text-xs font-semibold">New</span> : null}</span><span className="text-sm text-muted-foreground">{categoryLabel(f.category)}</span></Link></li>
        ))}</ul>
      ) : <WidgetEmpty icon={def.icon}><span className="text-base">No files yet.</span></WidgetEmpty>}</Body>
    </WidgetShell>
  );
}

function Events({ def }: WidgetProps) {
  const d = useCard<EventCard[]>(def.dataKey);
  return (
    <WidgetShell icon={CalendarDays} title={def.title} href="/client/events" hrefLabel="All">
      <Body d={d}>{(list) => list.length ? (
        <ul className="divide-y">{list.slice(0, 4).map((e) => (
          <li key={e.id}><Link href="/client/events" className="block py-3 hover:underline">
            <span className="block text-base font-medium">{e.title}</span>
            <span className="text-sm text-muted-foreground">{new Date(e.startAt).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: e.timezone || "America/Phoenix" })}{` · ${e.place}`}</span>
            {e.mine ? <span className="block text-sm font-semibold">{e.mine}</span> : null}
          </Link></li>
        ))}</ul>
      ) : <WidgetEmpty icon={CalendarDays}><span className="text-base">No events right now. Check back soon.</span></WidgetEmpty>}</Body>
    </WidgetShell>
  );
}

function Articles({ def }: WidgetProps) {
  const d = useCard<ArticleCard[]>(def.dataKey);
  return (
    <WidgetShell icon={BookOpen} title={def.title} href="/client/resources" hrefLabel="All">
      <Body d={d}>{(list) => list.length ? (
        <ul className="divide-y">{list.map((a) => (
          <li key={a.href}><Link href={a.href} className="block py-3 hover:underline">
            <span className="block text-base font-medium">{a.title}</span>
            <span className="text-sm text-muted-foreground">{a.minutes} min read</span>
          </Link></li>
        ))}</ul>
      ) : <WidgetEmpty icon={BookOpen}><span className="text-base">New articles are on the way.</span></WidgetEmpty>}</Body>
    </WidgetShell>
  );
}

function Phases({ def }: WidgetProps) {
  return (
    <WidgetShell icon={def.icon} title={def.title}>
      <ol className="grid gap-3 pt-1 sm:grid-cols-3">{PHASES.map((p) => (
        <li key={p.n}><Link href={p.href} className="block h-full rounded-xl border p-4 transition hover:border-brand-gold">
          <span className="font-serif text-2xl text-gold">{p.n}</span>
          <span className="mt-1 block text-base font-semibold">{p.short}</span>
          <span className="mt-1 block text-sm text-muted-foreground">{p.tagline}</span>
        </Link></li>
      ))}</ol>
    </WidgetShell>
  );
}

function Contact({ def }: WidgetProps) {
  return (
    <WidgetShell icon={def.icon} title={def.title}>
      <div className="space-y-3 pt-1 text-base">
        <p><a href={CONTACT.phoneHref} className="text-lg font-semibold hover:underline">{CONTACT.phone}</a><span className="block text-sm text-muted-foreground">{CONTACT.hours}</span></p>
        {OFFICES.map((o) => (
          <p key={o.name}><a href={o.directions} target="_blank" rel="noopener noreferrer" className="hover:underline"><span className="block font-medium">{o.name}</span><span className="text-sm text-muted-foreground">{o.street}, {o.locality}</span></a></p>
        ))}
      </div>
    </WidgetShell>
  );
}

function Welcome() {
  return (
    <div className="sig-dash-hero flex h-full flex-col justify-center gap-2 rounded-[inherit] p-6">
      <p className="font-serif text-2xl">Welcome to your SIG portal</p>
      <p className="text-base text-muted-foreground">Reach your team, book a meeting and find helpful reading, all in one place.</p>
    </div>
  );
}

export default function ClientCard(p: WidgetProps) {
  switch (p.widget.kind) {
    case "c_welcome": return <Welcome />;
    case "c_planner": return <Team {...p} plannerOnly />;
    case "c_team": return <Team {...p} />;
    case "c_meeting": return <Meeting {...p} />;
    case "c_review": return <Review {...p} />;
    case "c_messages": return <Messages {...p} />;
    case "c_tasks": return <Tasks {...p} />;
    case "c_documents": return <Documents {...p} />;
    case "c_actions": return <Actions {...p} />;
    case "c_events": return <Events {...p} />;
    case "c_articles": return <Articles {...p} />;
    case "c_phases": return <Phases {...p} />;
    default: return <Contact {...p} />;
  }
}
