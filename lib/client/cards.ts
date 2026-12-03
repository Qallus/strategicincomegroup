import "server-only";
import { loadPublicEvents } from "@/lib/booking/data";
import { widgetRequest } from "@/lib/dashboard/requests";
import type { DashboardLayout, WidgetDataRequest, WidgetDataResult } from "@/lib/dashboard/types";
import { getAllPosts } from "@/lib/public-site/posts";
import { clientTeam } from "./data";
import type { ArticleCard, EventCard, TeamCard } from "./types";

/** Whose cards. Always from the login (or, for a staff preview, a checked account), never from the request. */
type Who = { contactId: string };

export async function clientEvents(): Promise<EventCard[]> {
  const now = Date.now();
  return (await loadPublicEvents())
    .filter((e) => e.audience !== "invite_only" && new Date(e.end_at ?? e.start_at).getTime() > now)
    .slice(0, 6)
    .map((e) => ({ title: e.title, href: `/events/${e.slug}`, startAt: e.start_at, timezone: e.timezone, place: e.location_type === "online" ? "Online" : e.location_name }));
}
export async function clientArticles(limit = 4): Promise<ArticleCard[]> {
  return (await getAllPosts()).slice(0, limit).map((p) => ({ title: p.title, href: `/resources/${p.slug}`, date: p.date, minutes: p.readingMinutes, image: p.image, excerpt: p.excerpt }));
}

const LOADERS: Record<string, (who: Who) => Promise<unknown>> = {
  c_team: (w) => clientTeam(w.contactId),
  c_events: () => clientEvents(),
  c_articles: () => clientArticles(),
};

export async function runClientRequests(who: Who, requests: WidgetDataRequest[]): Promise<Record<string, WidgetDataResult>> {
  const out: Record<string, WidgetDataResult> = {};
  const list = requests.filter((r) => r && typeof r.id === "string" && typeof r.key === "string").slice(0, 30);
  // Object.hasOwn: a key like "constructor" must not reach anything built in.
  await Promise.all([...new Map(list.map((r) => [r.id, r])).values()].map(async (r) => {
    if (!Object.hasOwn(LOADERS, r.key)) return void (out[r.id] = { ok: false, error: "Not available.", status: 403 });
    try {
      out[r.id] = { ok: true, data: await LOADERS[r.key](who) };
    } catch (e) {
      console.error(`[client cards] ${r.key}`, e);
      out[r.id] = { ok: false, error: "This card couldn't load.", status: 500 };
    }
  }));
  return out;
}

export async function seedFor(who: Who, layout: DashboardLayout) {
  return runClientRequests(who, layout.rows.flatMap((r) => r.widgets.map(widgetRequest)).filter((r): r is WidgetDataRequest => Boolean(r)));
}

/** Made-up team for the layout editors, so designing a page never opens a client's record. */
export async function sampleSeed(): Promise<Record<string, WidgetDataResult>> {
  const team: TeamCard[] = [
    { role: "planner", name: "Their planner", title: "Financial planner", photo: null, phone: null, email: null, bookingHref: null },
    { role: "csa", name: "Their CSA", title: "Client service associate", photo: null, phone: null, email: null, bookingHref: null },
  ];
  const ok = (data: unknown): WidgetDataResult => ({ ok: true, data });
  const [events, articles] = await Promise.all([clientEvents().catch(() => []), clientArticles().catch(() => [])]);
  return { "c_team:{}": ok(team), "c_events:{}": ok(events), "c_articles:{}": ok(articles) };
}
