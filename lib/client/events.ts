import "server-only";
import { createRegistration, loadEventBySlug, loadPublicEvents } from "@/lib/booking/data";
import { cancelRegistration, eventPlace, notifyEventCancelled, notifyEventRegistered } from "@/lib/booking/event-notify";
import { appUrl } from "@/lib/booking/notify";
import type { EventItem, EventRegistration } from "@/lib/booking/types";
import { logClientEvent, type ClientIdentity } from "./access";
import { db, ok } from "./admin";
import { ClientApiError } from "./guard";
import { clientContact, cleanAnswers, type Later } from "./meetings";
import type { ClientEvent } from "./types";

// Events a client may join. Invite-only events never show unless SIG has already signed them up.

const over = (e: EventItem) => new Date(e.end_at ?? e.start_at) <= new Date();

export async function clientEventList(contactId: string): Promise<ClientEvent[]> {
  const [all, mine] = await Promise.all([
    loadPublicEvents(),
    db().from("event_registrations").select("*, event:events(*)").eq("contact_id", contactId).neq("status", "canceled").then(ok),
  ]);
  const regs = (mine ?? []) as unknown as (EventRegistration & { event: EventItem | null })[];
  const open = all.filter((e) => e.audience !== "invite_only" && !over(e));
  const extra = regs.flatMap((r) => (r.event && r.event.status !== "draft" && !open.some((e) => e.id === r.event!.id) ? [r.event] : []));
  return [...open, ...extra].map((e) => {
    const r = regs.find((x) => x.event_id === e.id);
    const full = e.capacity != null && (e.registered_count ?? 0) >= e.capacity;
    const closed = e.status !== "published" || over(e) || Boolean(e.registration_closes_at && new Date(e.registration_closes_at) < new Date());
    return {
      id: e.id, slug: e.slug, title: e.title, summary: e.summary, image: e.cover_image_url, start: e.start_at, end: e.end_at, timezone: e.timezone, place: eventPlace(e),
      past: over(e), canceled: e.status === "canceled", price: e.price_cents > 0 ? e.price_cents / 100 : 0, maxParty: e.allow_guests === false ? 1 : e.max_party_size ?? 4, questions: e.custom_fields ?? [],
      joinable: e.registration_required && !closed && !(full && e.waitlist_enabled === false), needsSignUp: e.registration_required, full,
      mine: r ? { id: r.id, status: r.status, people: r.party_size, canCancel: (r.status === "registered" || r.status === "waitlisted") && new Date(e.start_at) > new Date() } : null,
      // The join link is only for people who have a spot.
      joinUrl: r?.status === "registered" && !over(e) ? e.online_url : null, note: r ? e.arrival_note ?? null : null,
    } satisfies ClientEvent;
  }).sort((a, b) => a.start.localeCompare(b.start));
}

export async function joinEvent(me: ClientIdentity, b: Record<string, unknown>, ip: string | null): Promise<{ waitlisted: boolean; later: Later }> {
  const event = await loadEventBySlug(String(b.slug ?? ""), { publicOnly: true });
  if (!event || event.audience === "invite_only") throw new ClientApiError("Event not found.", 404);
  if (!event.registration_required) throw new ClientApiError("No sign-up needed. Just come.", 400);
  if (over(event) || (event.registration_closes_at && new Date(event.registration_closes_at) < new Date())) throw new ClientApiError("Sign-up for this event has closed.", 409);
  const c = await clientContact(me.contactId);
  const answers = cleanAnswers(event.custom_fields, b.answers);
  const { registration, waitlisted } = await createRegistration({
    event_id: event.id, name: c.name, email: c.email, phone: c.phone, party_size: Number.isInteger(b.people) ? (b.people as number) : 1, answers, source: "client_portal", contact_id: me.contactId,
  }).catch((e) => { throw e instanceof Error && /already signed up|full|closed|not open/i.test(e.message) ? new ClientApiError(e.message, 409) : e; });
  await logClientEvent({ contactId: me.contactId, actorId: me.profileId, actorType: "client", action: "event_joined", details: { event_id: event.id, title: event.title, waitlisted }, ip });
  return { waitlisted, later: () => notifyEventRegistered({ event, registration, cancelUrl: `${appUrl()}/client/events` }) };
}

export async function leaveEvent(me: ClientIdentity, b: Record<string, unknown>, ip: string | null): Promise<Later> {
  const id = String(b.id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new ClientApiError("Sign-up not found.", 404);
  const row = ok(await db().from("event_registrations").select("*, event:events(*)").eq("id", id).eq("contact_id", me.contactId).maybeSingle()) as unknown as (EventRegistration & { event: EventItem | null }) | null;
  if (!row?.event) throw new ClientApiError("Sign-up not found.", 404);
  const ev = row.event;
  const registration = await cancelRegistration(ev, row).catch((e) => { throw new ClientApiError(e instanceof Error ? e.message : "That didn't work.", 422); });
  await logClientEvent({ contactId: me.contactId, actorId: me.profileId, actorType: "client", action: "event_left", details: { event_id: ev.id, title: ev.title }, ip });
  return async () => notifyEventCancelled({ event: (await loadEventBySlug(ev.slug).catch(() => null)) ?? ev, registration });
}
