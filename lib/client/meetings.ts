import "server-only";
import { BOOKING_SMS_CONSENT_TEXT } from "@/lib/booking/consent";
import { createBooking } from "@/lib/booking/data";
import { cancelBooking, changeState, openSlots, rescheduleBooking, resolveHostStaffId, SlotTakenError } from "@/lib/booking/manage";
import { utcToZonedDate } from "@/lib/booking/availability";
import { appUrl, locationText, notifyBookingChanged, notifyBookingCreated } from "@/lib/booking/notify";
import type { Booking, BookingType, IntakeQuestion } from "@/lib/booking/types";
import { logClientEvent, type ClientIdentity } from "./access";
import { db, fullName, ok, teamsFor } from "./admin";
import { ClientApiError } from "./guard";
import type { BookableMeeting, MeetingCard } from "./types";

// A client's own meetings. contactId always comes from the login. Every lookup by id also
// filters on it, so another client's meeting id simply isn't found.

const MAX_UPCOMING = 5;
const portalLink = () => `${appUrl()}/client/appointments`;

export async function clientContact(contactId: string) {
  const c = ok(await db().from("contacts").select("first_name,last_name,email,phone").eq("id", contactId).single())!;
  return { name: fullName(c), email: (c.email as string | null) ?? null, phone: (c.phone as string | null) ?? null };
}

/** Only known questions, as short text. Required ones must be answered. */
export function cleanAnswers(questions: IntakeQuestion[] | null, raw: unknown): Record<string, string> {
  const given = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const out: Record<string, string> = {};
  for (const q of questions ?? []) {
    const v = Object.hasOwn(given, q.key) && typeof given[q.key] === "string" ? (given[q.key] as string).trim().slice(0, 2000) : "";
    if (q.required && !v) throw new ClientApiError(`Please answer: ${q.label}`, 400);
    if (v && q.type === "select" && !(q.options ?? []).includes(v)) throw new ClientApiError(`Please choose an answer: ${q.label}`, 400);
    if (v) out[q.key] = v;
  }
  return out;
}

/** Meetings this client may book: their own planner's, and never the ones for new clients. */
async function typesFor(contactId: string): Promise<BookingType[]> {
  const planner = (await teamsFor([contactId])).get(contactId)?.planner;
  if (!planner) return [];
  const e = ok(await db().from("employee_profiles").select("slug").eq("id", planner.employeeId).maybeSingle());
  if (!e?.slug) return [];
  const rows = ok(await db().from("booking_types").select("*").eq("host_slug", e.slug).eq("is_active", true).eq("is_public", true).order("created_at")) as unknown as BookingType[];
  return rows.filter((t) => t.audience !== "new_clients");
}
async function typeFor(contactId: string, id: string) {
  const t = (await typesFor(contactId)).find((x) => x.id === id);
  if (!t) throw new ClientApiError("That meeting isn't available.", 404);
  return t;
}
export async function bookableMeetings(contactId: string): Promise<BookableMeeting[]> {
  return (await typesFor(contactId)).map((t) => ({
    id: t.id, name: t.name, description: t.description, minutes: t.duration_minutes, host: t.host_name ?? "your planner",
    where: locationText(t, t.office), timezone: t.timezone, maxAdvanceDays: t.max_advance_days, questions: t.questions ?? [],
    needsApproval: t.requires_approval !== false,
  }));
}

async function own(contactId: string, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new ClientApiError("Meeting not found.", 404);
  const booking = ok(await db().from("bookings").select("*").eq("id", id).eq("contact_id", contactId).maybeSingle()) as unknown as Booking | null;
  const type = booking ? (ok(await db().from("booking_types").select("*").eq("id", booking.booking_type_id).maybeSingle()) as unknown as BookingType | null) : null;
  if (!booking || !type) throw new ClientApiError("Meeting not found.", 404);
  return { booking, type };
}

export async function clientMeetings(contactId: string): Promise<MeetingCard[]> {
  const { data, error } = await db().from("bookings").select("*, t:booking_types(*)").eq("contact_id", contactId).order("start_at", { ascending: false }).limit(200);
  if (error) throw error;
  return ((data ?? []) as unknown as (Booking & { t: BookingType | null })[]).flatMap((b) => {
    if (!b.t) return [];
    const state = changeState(b, b.t);
    return [{
      id: b.id, reference: b.reference, name: b.t.name, host: b.t.host_name ?? "SIG", start: b.start_at, end: b.end_at, timezone: b.timezone, where: locationText(b, b.t.office),
      status: b.status, upcoming: b.status !== "canceled" && b.status !== "completed" && b.status !== "no_show" && new Date(b.end_at) > new Date(), canChange: state.ok, cutoff: state.cutoff, maxAdvanceDays: b.t.max_advance_days,
      declined: b.status === "canceled" && Boolean(b.declined_at),
    }];
  });
}
export async function nextMeeting(contactId: string): Promise<MeetingCard | null> {
  return (await clientMeetings(contactId)).filter((m) => m.upcoming).at(-1) ?? null;
}

export async function newSlots(contactId: string, typeId: string) {
  return openSlots(await typeFor(contactId, typeId));
}
export async function moveSlots(contactId: string, bookingId: string) {
  const { booking, type } = await own(contactId, bookingId);
  if (!changeState(booking, type).ok) return [];
  return (await openSlots(type, undefined, undefined, booking.id)).filter((s) => Date.parse(s.start) !== Date.parse(booking.start_at));
}

type Consent = { ip: string | null; userAgent: string | null };
export type Later = () => Promise<unknown>;

/** Each change returns the emails to send after the reply, so a slow email never holds it up. */
export async function bookMeeting(me: ClientIdentity, b: Record<string, unknown>, consent: Consent): Promise<Later & { status: Booking["status"] }> {
  const type = await typeFor(me.contactId, String(b.typeId ?? ""));
  const start = new Date(String(b.start ?? ""));
  if (Number.isNaN(start.getTime())) throw new ClientApiError("Please pick a time.", 400);
  const c = await clientContact(me.contactId);
  const phone = typeof b.phone === "string" && b.phone.trim() ? b.phone.trim().slice(0, 40) : c.phone;
  const answers = cleanAnswers(type.questions, b.answers);
  const notify = { email: b.notifyEmail === true && Boolean(c.email), sms: b.notifySms === true };
  if (notify.sms && (phone ?? "").replace(/\D/g, "").length < 10) throw new ClientApiError("Add a mobile number to get text reminders.", 400);
  if ((await clientMeetings(me.contactId)).filter((m) => m.upcoming).length >= MAX_UPCOMING) throw new ClientApiError("You already have several meetings booked. Please call us to add another.", 409);
  const day = utcToZonedDate(start, type.timezone);
  if (!(await openSlots(type, day, day)).some((s) => Date.parse(s.start) === start.getTime())) throw new SlotTakenError();
  const booking = await createBooking({
    booking_type_id: type.id, host_slug: type.host_slug ?? null, host_staff_id: await resolveHostStaffId(type).catch(() => type.host_staff_id ?? null), contact_id: me.contactId,
    invitee_name: c.name, invitee_email: c.email, invitee_phone: phone, start_at: start.toISOString(), end_at: new Date(start.getTime() + type.duration_minutes * 60_000).toISOString(),
    timezone: type.timezone, location_type: type.location_type, location_details: type.location_details, answers, source: "client_portal", status: type.requires_approval ? "pending" : "confirmed",
    notify: { ...notify, sms_consent_text: notify.sms ? BOOKING_SMS_CONSENT_TEXT : null, consent_ip: consent.ip, consent_user_agent: consent.userAgent },
  }).catch((e) => { throw /just taken/i.test(String(e?.message)) ? new SlotTakenError() : e; });
  await log(me, "meeting_booked", booking, consent.ip);
  return Object.assign(() => notifyBookingCreated({ booking, type, notify, consent, manageUrl: portalLink() }), { status: booking.status });
}

export async function moveMeeting(me: ClientIdentity, b: Record<string, unknown>, ip: string | null): Promise<Later> {
  const { booking, type } = await own(me.contactId, String(b.id ?? ""));
  needOpen(booking, type);
  const start = String(b.start ?? "");
  if (Number.isNaN(Date.parse(start)) || Date.parse(start) < Date.now()) throw new ClientApiError("Please pick a time.", 400);
  const { booking: moved, previous } = await rescheduleBooking({ booking, type, startIso: start, by: "client" });
  await log(me, "meeting_moved", moved, ip);
  return () => notifyBookingChanged({ kind: "rescheduled", booking: moved, type, previous, by: "client", manageUrl: portalLink() });
}

export async function cancelMeeting(me: ClientIdentity, b: Record<string, unknown>, ip: string | null): Promise<Later> {
  const { booking, type } = await own(me.contactId, String(b.id ?? ""));
  needOpen(booking, type);
  const gone = await cancelBooking({ booking, type, reason: typeof b.reason === "string" ? b.reason : null, by: "client" })
    .catch((e) => { throw /already/i.test(String(e?.message)) ? new ClientApiError("This meeting is already canceled.", 422) : e; });
  await log(me, "meeting_canceled", gone, ip);
  return () => notifyBookingChanged({ kind: "cancelled", booking: gone, type, by: "client", reason: gone.cancel_reason });
}

function needOpen(booking: Booking, type: BookingType) {
  const s = changeState(booking, type);
  if (!s.ok) throw new ClientApiError(s.reason === "too_late" ? "It's too close to your meeting to change it online. Please call us." : "This meeting can't be changed online.", 422);
}
const log = (me: ClientIdentity, action: string, b: Booking, ip: string | null) =>
  logClientEvent({ contactId: me.contactId, actorId: me.profileId, actorType: "client", action, details: { booking_id: b.id, reference: b.reference, start_at: b.start_at }, ip });
