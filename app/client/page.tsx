import { Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { requireClientPage } from "@/lib/client/guard";
import { clientHome } from "@/lib/client/data";

export default async function ClientHomePage() {
  const me = await requireClientPage("/client");
  const { firstName, team } = await clientHome(me);
  return (
    <div className="space-y-8">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-gold">Client portal</p>
        <h1 className="mt-2 font-serif text-4xl">{firstName ? `Welcome, ${firstName}` : "Welcome"}</h1>
      </div>
      <section className="space-y-4">
        <h2 className="font-serif text-2xl">Your team</h2>
        {team.length ? (
          <div className="grid gap-4 sm:grid-cols-2">
            {team.map((m) => (
              <Card key={m.role}>
                <CardContent className="flex items-center gap-4 p-5">
                  {m.photo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={m.photo} alt="" className="h-20 w-20 shrink-0 rounded-full object-cover object-top" />
                  ) : null}
                  <div className="min-w-0">
                    <p className="text-sm text-muted-foreground">{m.role === "planner" ? "Your planner" : "Your client service associate"}</p>
                    <p className="text-lg font-semibold">{m.name}</p>
                    {m.title ? <p className="text-sm text-muted-foreground">{m.title}</p> : null}
                    {m.bookingHref ? <Button asChild variant="outline" className="mt-3"><a href={m.bookingHref}>Book a meeting</a></Button> : null}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        ) : (
          <p className="text-base text-muted-foreground">We&rsquo;re setting up your team. Call us any time in the meantime.</p>
        )}
      </section>
      <Button asChild className="h-12 text-base"><a href="tel:+14804667070"><Phone className="h-4 w-4" /> Call (480) 466-7070</a></Button>
    </div>
  );
}
