import Link from "next/link";
import { redirect } from "next/navigation";
import { CalendarCheck, Mail, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { clientTeam } from "@/lib/client/data";
import { requireClientPage } from "@/lib/client/guard";
import { pagesOff } from "@/lib/client/layouts";
import { CONTACT } from "@/lib/public-site/site-data";

export default async function ClientTeamPage() {
  const me = await requireClientPage("/client/team");
  if ((await pagesOff()).includes("team")) redirect("/client");
  const team = await clientTeam(me.contactId);
  return (
    <div className="space-y-6">
      <div><h1 className="font-serif text-4xl">My Team</h1><p className="mt-2 text-lg text-muted-foreground">The people who look after you at SIG.</p></div>
      {team.length ? (
        <div className="grid gap-5 md:grid-cols-2">
          {team.map((t) => (
            <section key={t.role} className="sig-dash-card space-y-5 p-6">
              <div className="flex items-center gap-5">
                {t.photo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={t.photo} alt="" className="h-28 w-28 shrink-0 rounded-full object-cover object-top" />
                ) : null}
                <div className="min-w-0">
                  <p className="text-sm text-muted-foreground">{t.role === "planner" ? "Your planner" : "Your client service associate"}</p>
                  <h2 className="font-serif text-2xl">{t.name}</h2>
                  {t.title ? <p className="text-base text-muted-foreground">{t.title}</p> : null}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {t.role === "planner" ? <Button asChild className="h-12 text-base"><Link href="/client/appointments?book=1"><CalendarCheck className="h-5 w-5" /> Book a meeting</Link></Button> : null}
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
