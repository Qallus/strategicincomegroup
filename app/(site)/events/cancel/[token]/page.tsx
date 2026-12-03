import Link from "next/link";
import { Container } from "@/components/public-site/blocks";
import { Button } from "@/components/ui/button";
import { eventPlace, registrationByToken } from "@/lib/booking/event-notify";
import { CONTACT } from "@/lib/public-site/site-data";
import { CancelButton } from "./cancel-button";

export const dynamic = "force-dynamic";
export const metadata = { title: "Cancel your spot", robots: { index: false, follow: false }, referrer: "no-referrer" as const };

export default async function CancelEventPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const found = await registrationByToken(token);
  const e = found?.event;
  const state = !found || !e ? "missing" : found.registration.status === "canceled" ? "canceled" : new Date(e.start_at) <= new Date() ? "past" : "open";
  return (
    <Container className="max-w-2xl py-20">
      <section className="rounded-2xl border bg-card p-6 shadow-sm sm:p-10">
        <h1 className="font-serif text-4xl">{state === "open" ? "Cancel your spot?" : state === "canceled" ? "Your spot is canceled" : state === "past" ? "This event has started" : "This link isn't valid"}</h1>
        {e ? (
          <p className="mt-4 text-lg">
            <strong className="block">{e.title}</strong>
            <span className="text-muted-foreground">{new Date(e.start_at).toLocaleString("en-US", { timeZone: e.timezone, weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" })}<br />{eventPlace(e)}</span>
          </p>
        ) : null}
        {state === "open" ? <CancelButton token={token} /> : <Button asChild className="mt-6 h-12 text-base"><Link href="/events">See events</Link></Button>}
        <p className="mt-6 text-muted-foreground">Questions? Call <a className="font-semibold hover:underline" href={CONTACT.phoneHref}>{CONTACT.phone}</a>.</p>
      </section>
    </Container>
  );
}
