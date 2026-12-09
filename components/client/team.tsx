import Link from "next/link";
import { CalendarCheck, ExternalLink, Mail, MapPin, MessageSquare, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { TeamCard } from "@/lib/client/types";
import { CONTACT } from "@/lib/public-site/site-data";

const initials = (name: string) => name.split(",")[0].split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase();

export function ClientTeam({ team, canMessage = true }: { team: TeamCard[]; canMessage?: boolean }) {
  return (
    <div className="space-y-6">
      <div><h1 className="font-serif text-4xl">My Team</h1><p className="mt-2 text-lg text-muted-foreground">The people who look after you at SIG.</p></div>
      {team.length ? (
        <div className="grid items-start gap-5 md:grid-cols-2">
          {team.map((t) => (
            <section key={t.role} className="sig-dash-card space-y-5 p-6">
              <div className="flex items-center gap-5">
                {t.photo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={t.photo} alt="" className="h-28 w-28 shrink-0 rounded-full object-cover object-top" />
                ) : (
                  <span aria-hidden className="flex h-28 w-28 shrink-0 items-center justify-center rounded-full bg-brand-gold/15 font-serif text-4xl text-gold ring-1 ring-brand-gold/30">{initials(t.name)}</span>
                )}
                <div className="min-w-0">
                  <p className="text-sm text-muted-foreground">{t.role === "planner" ? "Your planner" : "Your client service associate"}</p>
                  <h2 className="text-balance font-serif text-2xl">{t.name}</h2>
                  {t.title ? <p className="text-base text-muted-foreground">{t.title}</p> : null}
                  {t.office ? <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground"><MapPin className="h-4 w-4 shrink-0" aria-hidden />{t.office}</p> : null}
                </div>
              </div>
              {t.about || t.hobbies ? (
                <div className="space-y-3 border-t border-border/60 pt-5 text-base leading-relaxed text-muted-foreground">
                  {t.about ? <p>{t.about}</p> : null}
                  {t.hobbies ? <p><span className="font-semibold text-foreground">Outside work: </span>{t.hobbies}</p> : null}
                  {t.profileHref ? (
                    <a href={t.profileHref} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 font-semibold text-foreground hover:underline">
                      Read {t.name.split(/[\s,]/)[0]}&rsquo;s full story <ExternalLink className="h-4 w-4" aria-hidden /><span className="sr-only">(opens in a new tab)</span>
                    </a>
                  ) : null}
                </div>
              ) : null}
              <div className="flex flex-wrap gap-2">
                {t.role === "planner" ? <Button asChild className="h-12 text-base"><Link href="/client/appointments?book=1"><CalendarCheck className="h-5 w-5" /> Book a meeting</Link></Button> : null}
                {canMessage ? <Button asChild variant={t.role === "planner" ? "outline" : "default"} className="h-12 text-base"><Link href="/client/messages"><MessageSquare className="h-5 w-5" /> Message</Link></Button> : null}
                <Button asChild variant="outline" className="h-12 text-base"><a href={t.phone ? `tel:${t.phone.replace(/[^+\d]/g, "")}` : CONTACT.phoneHref}><Phone className="h-5 w-5" /> {t.phone || CONTACT.phone}</a></Button>
                {t.email ? <Button asChild variant="outline" className="h-12 text-base"><a href={`mailto:${t.email}`}><Mail className="h-5 w-5" /> Email</a></Button> : null}
              </div>
            </section>
          ))}
        </div>
      ) : <p className="sig-dash-card p-6 text-lg">We&rsquo;re setting up your team. Call <a className="font-semibold hover:underline" href={CONTACT.phoneHref}>{CONTACT.phone}</a> any time.</p>}
    </div>
  );
}
