import "server-only";
import { makeRequest, widgetRequest } from "@/lib/dashboard/requests";
import type { DashboardLayout, WidgetDataRequest, WidgetDataResult } from "@/lib/dashboard/types";
import { getAllPosts } from "@/lib/public-site/posts";
import { getPublicMarkets } from "@/lib/markets/finnhub";
import { getWeather } from "@/lib/weather/open-meteo";
import { clientTeam } from "./data";
import { clientDocs } from "./documents";
import { clientEventList } from "./events";
import { pagesOff } from "./layouts";
import { clientThread, unreadForClient } from "./messages";
import { nextMeeting } from "./meetings";
import { reviewCard } from "./plan";
import { SAMPLE_START, clientStart } from "./start";
import { WEATHER_PLACES } from "./widgets";
import { clientTasks } from "./tasks";
import type { ArticleCard, ClientTask, DocCard, EventCard, MessageCard, TeamCard } from "./types";

/** Whose cards. Always from the login (or, for a staff preview, a checked account), never from the request. */
type Who = { contactId: string; profileId?: string | null };

export async function clientEvents(contactId: string): Promise<EventCard[]> {
  return (await clientEventList(contactId)).filter((e) => !e.past && !e.canceled).slice(0, 6)
    .map((e) => ({ id: e.id, title: e.title, startAt: e.start, timezone: e.timezone, place: e.place, mine: e.mine ? (e.mine.status === "waitlisted" ? "Waitlist" : "Signed up") : null }));
}
export async function clientArticles(limit = 4): Promise<ArticleCard[]> {
  return (await getAllPosts()).slice(0, limit).map((p) => ({ title: p.title, href: `/resources/${p.slug}`, date: p.date, minutes: p.readingMinutes, image: p.image, excerpt: p.excerpt }));
}

/** A page that's turned off shows nothing on its card either. */
async function cardDocs(contactId: string): Promise<DocCard[]> {
  if ((await pagesOff()).includes("documents")) return [];
  return ((await clientDocs(contactId)) ?? []).filter((d) => d.from !== "You").slice(0, 4).map((d) => ({ id: d.id, title: d.title, category: d.category, at: d.at, isNew: d.isNew }));
}
async function cardTasks(contactId: string): Promise<ClientTask[]> {
  if ((await pagesOff()).includes("tasks")) return [];
  return ((await clientTasks(contactId)) ?? []).filter((t) => t.status === "open").slice(0, 4);
}

async function cardMessages(w: Who): Promise<MessageCard> {
  if ((await pagesOff()).includes("messages")) return { unread: 0, last: null };
  const [t, unread] = await Promise.all([clientThread(w.contactId), w.profileId ? unreadForClient(w.contactId, w.profileId) : 0]);
  const m = t?.messages.at(-1);
  return { unread, last: m ? { name: m.from === "client" ? "You" : m.name, body: (m.body || "Sent a file").slice(0, 140), at: m.at } : null };
}

const PUBLIC_KEYS = ["weather", "markets"];
const LOADERS: Record<string, (who: Who, params: Record<string, unknown>) => Promise<unknown>> = {
  c_start: (w) => clientStart(w.contactId),
  c_team: (w) => clientTeam(w.contactId),
  c_meeting: (w) => nextMeeting(w.contactId),
  c_messages: cardMessages,
  c_review: async (w) => ((await pagesOff()).includes("plan") ? { next: null } : reviewCard(w.contactId)),
  c_tasks: (w) => cardTasks(w.contactId),
  c_documents: (w) => cardDocs(w.contactId),
  c_events: (w) => clientEvents(w.contactId),
  c_articles: () => clientArticles(),
  // The same list as the homepage strip.
  markets: () => getPublicMarkets(),
  weather: (_w, p) => getWeather(WEATHER_PLACES.find((x) => x === p.location) ?? "phoenix"),
};

export async function runClientRequests(who: Who, requests: WidgetDataRequest[]): Promise<Record<string, WidgetDataResult>> {
  const out: Record<string, WidgetDataResult> = {};
  const list = requests.filter((r) => r && typeof r.id === "string" && typeof r.key === "string").slice(0, 30);
  // Object.hasOwn: a key like "constructor" must not reach anything built in.
  await Promise.all([...new Map(list.map((r) => [r.id, r])).values()].map(async (r) => {
    if (!Object.hasOwn(LOADERS, r.key)) return void (out[r.id] = { ok: false, error: "Not available.", status: 403 });
    try {
      out[r.id] = { ok: true, data: await LOADERS[r.key](who, r.params && typeof r.params === "object" ? r.params : {}) };
    } catch (e) {
      console.error(`[client cards] ${r.key}`, e);
      out[r.id] = { ok: false, error: "This card couldn't load.", status: 500 };
    }
  }));
  return out;
}

/** Weather and markets only, for previews: nothing here reads a client's record. */
export const runPublicRequests = (requests: WidgetDataRequest[]) => runClientRequests({ contactId: NOBODY }, requests.filter((r) => PUBLIC_KEYS.includes(r?.key)));

/** skipPublic: the live page loads weather and markets after it opens, so a slow service never holds up a client. */
export async function seedFor(who: Who, layout: DashboardLayout, { skipPublic = false } = {}) {
  return runClientRequests(who, layout.rows.flatMap((r) => r.widgets.map(widgetRequest)).filter((r): r is WidgetDataRequest => Boolean(r) && !(skipPublic && PUBLIC_KEYS.includes(r!.key))));
}
/** Weather and markets for pages that don't load their own data. */
export async function publicSeed(): Promise<Record<string, WidgetDataResult>> {
  const [markets, all] = await Promise.all([getPublicMarkets().catch(() => null), Promise.all(WEATHER_PLACES.map((p) => getWeather(p).then((data): [string, WidgetDataResult] => [makeRequest("weather", { location: p }).id, { ok: true, data }]).catch(() => null)))]);
  return { ...Object.fromEntries(all.filter((x) => x !== null)), ...(markets ? { [makeRequest("markets").id]: { ok: true as const, data: markets } } : {}) };
}

const NOBODY = "00000000-0000-0000-0000-000000000000";
/** Made-up team for the layout editors, so designing a page never opens a client's record. */
export async function sampleSeed(): Promise<Record<string, WidgetDataResult>> {
  const team: TeamCard[] = [
    { role: "planner", name: "Their planner", title: "Financial planner", photo: null, phone: null, email: null, bookingHref: null },
    { role: "csa", name: "Their CSA", title: "Client service associate", photo: null, phone: null, email: null, bookingHref: null },
  ];
  const ok = (data: unknown): WidgetDataResult => ({ ok: true, data });
  const [events, articles, live] = await Promise.all([clientEvents(NOBODY).catch(() => []), clientArticles().catch(() => []), publicSeed()]);
  return { ...live, "c_start:{}": ok(SAMPLE_START), "c_team:{}": ok(team), "c_meeting:{}": ok(null), "c_messages:{}": ok({ unread: 0, last: null }), "c_review:{}": ok({ next: null }), "c_tasks:{}": ok([]), "c_documents:{}": ok([]), "c_events:{}": ok(events), "c_articles:{}": ok(articles) };
}
