// Emails and team alerts for event sign-ups. Nothing here may fail a sign-up or a cancellation.
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { hasSmtpConfig, sendSmtpEmail } from "@/lib/email/smtp";
import { createDashboardNotification } from "@/lib/notifications/notify";
import { CONTACT } from "@/lib/public-site/site-data";
import { buildIcs, type CalendarEvent } from "./ics";
import { isTokenShape, sha256 } from "./manage";
import { emailShell, esc, firstName, fmtWhen, siteUrl, tzLabel } from "./notify";
import type { EventItem, EventRegistration } from "./types";

type Input = { event: EventItem; registration: EventRegistration; cancelUrl?: string | null };

export const eventCancelUrl = (token: string) => `${siteUrl()}/events/cancel/${token}`;
/** One email address can be sent this many confirmations for one event. */
const MAX_EMAILS = 4;

export const eventPlace = (e: EventItem) =>
  e.location_type === "online" ? "Online" : [e.location_name, e.location_address].filter(Boolean).join(", ") || "Details to follow";

export function eventCalendar(e: EventItem, uid: string, cancelled = false): CalendarEvent {
  return {
    uid: `event-${uid}`,
    title: e.title,
    description: [e.summary, `Questions? Call ${CONTACT.phone}.`].filter(Boolean).join("\n"),
    location: eventPlace(e),
    start: e.start_at,
    end: e.end_at ?? new Date(Date.parse(e.start_at) + 3_600_000).toISOString(),
    organizerName: "Strategic Income Group",
    organizerEmail: CONTACT.email,
    url: `${siteUrl()}/events/${e.slug}`,
    sequence: cancelled ? 1 : 0,
    method: cancelled ? "CANCEL" : "PUBLISH",
  };
}

async function send(e: EventItem, r: EventRegistration, cancelled: boolean, cancelUrl?: string | null) {
  if (!r.email || !(await hasSmtpConfig())) return;
  const wait = r.status === "waitlisted" && !cancelled;
  const when = fmtWhen(e.start_at, e.timezone);
  const heading = cancelled ? "Sign-up canceled" : wait ? "You're on the waitlist" : "You're signed up";
  const intro = cancelled
    ? `Hi ${firstName(r.name)}, your spot at ${e.title} is canceled. We hope to see you next time.`
    : wait
      ? `Hi ${firstName(r.name)}, ${e.title} is full right now. You're on the waitlist, and we'll reach out if a spot opens.`
      : `Hi ${firstName(r.name)}, you're signed up for ${e.title}. We look forward to seeing you.`;
  const rows: [string, string][] = [
    [cancelled ? "Was" : "When", `${when} (${tzLabel(e.timezone)})`],
    ["Where", eventPlace(e)],
    ["People", String(r.party_size || 1)],
    ...(!cancelled && !wait ? ([["Join link", e.online_url ?? ""], ["Meeting ID", e.meeting_id ?? ""], ["On arrival", e.arrival_note ?? ""]] as [string, string][]) : []),
  ];
  const link = !cancelled && cancelUrl ? `Can't make it? <a href="${esc(cancelUrl)}" style="color:#1b2f6e">Cancel your spot</a>, or call` : "Questions? Call";
  await sendSmtpEmail({
    to: r.email,
    subject: `${cancelled ? "Canceled" : wait ? "Waitlist" : "Confirmed"}: ${e.title}`,
    html: emailShell({
      preheader: `${e.title} · ${when}`, heading, intro, rows,
      cta: { label: cancelled ? "See other events" : "Event details", href: cancelled ? `${siteUrl()}/events` : `${siteUrl()}/events/${e.slug}` },
      footer: `${link} <a href="${CONTACT.phoneHref}" style="color:#1b2f6e">${CONTACT.phone}</a>.<br/>Strategic Income Group`,
    }),
    text: [intro, "", ...rows.filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`), "", !cancelled && cancelUrl ? `Cancel your spot: ${cancelUrl}` : "", `Questions? Call ${CONTACT.phone}.`].join("\n"),
    ...(wait ? {} : { attachments: [{ filename: "event.ics", content: Buffer.from(buildIcs(eventCalendar(e, r.id, cancelled)), "utf8"), contentType: `text/calendar; charset=utf-8; method=${cancelled ? "CANCEL" : "PUBLISH"}` }] }),
  });
}

async function tellTeam(e: EventItem, r: EventRegistration, cancelled: boolean) {
  const open = cancelled && (e.waitlist_count ?? 0) > 0 ? ` · ${e.waitlist_count} on the waitlist` : "";
  await createDashboardNotification({
    type: cancelled ? "event_cancelled" : "event_registered",
    title: `${cancelled ? "Event sign-up canceled" : r.status === "waitlisted" ? "Event waitlist" : "Event sign-up"}: ${r.name}`,
    message: `${e.title}${r.party_size > 1 ? ` · ${r.party_size} people` : ""}${open}`,
    userId: e.host_staff_id,
    category: "bookings",
    ...(open ? { severity: "warning" as const } : {}),
    metadata: { event_id: e.id, registration_id: r.id, href: "/dashboard/bookings" },
  });
}

async function quietly(what: string, jobs: (() => Promise<unknown>)[]) {
  for (const j of jobs) try { await j(); } catch (e) { console.error(`[event-notify] ${what}`, e instanceof Error ? e.message : e); }
}

export async function notifyEventRegistered({ event, registration: r, cancelUrl }: Input) {
  await quietly("registered", [
    async () => {
      if (!r.email) return;
      const { count } = await createSupabaseAdminClient().from("event_registrations").select("id", { count: "exact", head: true }).eq("event_id", event.id).eq("email", r.email);
      if ((count ?? 0) <= MAX_EMAILS) await send(event, r, false, cancelUrl);
    },
    () => tellTeam(event, r, false),
  ]);
}

export async function notifyEventCancelled({ event, registration: r }: Input) {
  await quietly("cancelled", [() => send(event, r, true), () => tellTeam(event, r, true)]);
}

// ── Cancelling ───────────────────────────────────────────────────────────────
export async function registrationByToken(token: string): Promise<{ event: EventItem; registration: EventRegistration } | null> {
  if (!isTokenShape(token)) return null;
  const { data, error } = await createSupabaseAdminClient().from("event_registrations").select("*, event:events(*)").eq("cancel_token_hash", sha256(token)).maybeSingle();
  if (error || !data?.event) return null;
  const { event, ...registration } = data as unknown as EventRegistration & { event: EventItem };
  return { event, registration: registration as EventRegistration };
}

/** Cancel an active sign-up before the event starts. Only one of two clicks at once can win. */
export async function cancelRegistration(event: EventItem, registration: EventRegistration): Promise<EventRegistration> {
  if (registration.status === "canceled") throw new Error("This sign-up is already canceled.");
  if (new Date(event.start_at) <= new Date()) throw new Error("This event has already started.");
  const now = new Date().toISOString();
  const { data, error } = await createSupabaseAdminClient().from("event_registrations")
    .update({ status: "canceled", cancelled_at: now, cancelled_by: "client", updated_at: now })
    .eq("id", registration.id).in("status", ["registered", "waitlisted"]).select("*").maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("This sign-up can't be canceled online. Please call us.");
  return data as unknown as EventRegistration;
}
