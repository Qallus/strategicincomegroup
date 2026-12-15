import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { GraphError, NotConnectedError, graph } from "@/lib/microsoft/graph";
import { resolveHostStaffId } from "@/lib/booking/manage";
import { appUrl, locationText } from "@/lib/booking/notify";
import type { Booking, BookingType } from "@/lib/booking/types";

// Outlook calendar sync, both ways, through each planner's own Microsoft 365 sign-in.
//   Dashboard → Outlook: every booking becomes an event on its planner's calendar; a reschedule
//     moves it, a cancellation removes it. The client is NOT added as an attendee, so Outlook
//     never sends them a second invitation (the dashboard already emails them).
//   Outlook → Dashboard: the planner's busy time in Outlook blocks those booking slots.
// Nothing here may break a booking: every failure is logged and recorded on the booking instead.

const BUSY_TTL = 60_000;
const busyCache = new Map<string, { at: number; blocks: { start: number; end: number }[] }>();

type SyncRow = Booking & {
  outlook_event_id?: string | null;
  outlook_profile_id?: string | null;
};

const db = () => createSupabaseAdminClient();
const missingColumn = (e: { code?: string; message?: string } | null) =>
  Boolean(e && (e.code === "42703" || e.code === "PGRST204" || /outlook_/.test(e.message ?? "")));

async function record(id: string, patch: Record<string, unknown>) {
  const { error } = await db().from("bookings").update(patch).eq("id", id);
  if (error && !missingColumn(error)) console.error("[outlook] could not record sync state", error.message);
}

/** Whose calendar a booking belongs on: its host, else its booking page's planner. */
async function hostFor(b: Pick<Booking, "host_staff_id">, type: Pick<BookingType, "host_staff_id" | "host_slug"> | null) {
  if (b.host_staff_id) return b.host_staff_id;
  return type ? resolveHostStaffId(type) : null;
}

async function isConnected(profileId: string) {
  const { data } = await db().from("microsoft_connections").select("profile_id").eq("profile_id", profileId).maybeSingle();
  return Boolean(data);
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function eventBody(b: Booking, type: BookingType | null) {
  const rows: [string, string | null | undefined][] = [
    ["Client", b.invitee_name],
    ["Email", b.invitee_email],
    ["Phone", b.invitee_phone],
    ["Meeting", type?.name],
    ["Where", locationText(b, type?.office)],
    ["Reference", b.reference],
  ];
  const list = rows
    .filter(([, v]) => v)
    .map(([k, v]) => `<tr><td style="padding:2px 12px 2px 0;color:#666">${k}</td><td style="padding:2px 0">${escape(String(v))}</td></tr>`)
    .join("");
  // Intake answers and notes stay in the dashboard; the event only links to them.
  return `<p>Booked through the SIG dashboard.</p><table>${list}</table><p><a href="${appUrl()}/dashboard/bookings">Open in the SIG dashboard</a></p>`;
}

function eventPayload(b: Booking, type: BookingType | null) {
  const utc = (iso: string) => ({ dateTime: new Date(iso).toISOString().replace("Z", ""), timeZone: "UTC" });
  // A request waiting for approval shows as tentative, so the planner sees it but it reads as not final.
  const requested = b.status === "pending";
  return {
    subject: `${requested ? "Requested: " : ""}${type?.name ?? "Appointment"}: ${b.invitee_name}`,
    body: { contentType: "HTML", content: eventBody(b, type) },
    start: utc(b.start_at),
    end: utc(b.end_at),
    location: { displayName: locationText(b, type?.office) },
    showAs: requested ? "tentative" : "busy",
    isReminderOn: true,
    reminderMinutesBeforeStart: 15,
    categories: ["SIG Dashboard"],
  };
}

async function loadBooking(id: string): Promise<{ row: SyncRow; type: BookingType | null } | null> {
  const { data, error } = await db().from("bookings").select("*").eq("id", id).maybeSingle();
  if (error || !data) return null;
  const row = data as SyncRow;
  // Before 202612150410 runs there's nowhere to remember the event id, so don't create any
  // (they'd be duplicated on every change).
  if (!("outlook_event_id" in row)) return null;
  const { data: type } = await db().from("booking_types").select("*").eq("id", row.booking_type_id).maybeSingle();
  return { row, type: (type ?? null) as BookingType | null };
}

async function removeEvent(profileId: string, eventId: string) {
  try {
    await graph(profileId, `/me/events/${encodeURIComponent(eventId)}`, { method: "DELETE" });
  } catch (e) {
    // Already gone (the planner deleted it) is fine.
    if (!(e instanceof GraphError && e.status === 404)) throw e;
  }
}

/**
 * Bring one booking's Outlook event in line with the booking. Safe to call any number of times.
 * Returns what happened, for the "sync now" button; never throws.
 */
export async function syncBookingToOutlook(bookingId: string): Promise<"created" | "updated" | "removed" | "skipped" | "failed"> {
  const loaded = await loadBooking(bookingId).catch(() => null);
  if (!loaded) return "skipped";
  const { row: b, type } = loaded;
  try {
    const host = await hostFor(b, type);
    const wantEvent = b.status !== "canceled" && Boolean(host);

    // Host changed or booking cancelled: take the old event off the old calendar.
    if (b.outlook_event_id && b.outlook_profile_id && (!wantEvent || b.outlook_profile_id !== host)) {
      await removeEvent(b.outlook_profile_id, b.outlook_event_id).catch((e) => {
        if (!(e instanceof NotConnectedError)) throw e;
      });
      await record(b.id, { outlook_event_id: null, outlook_profile_id: null, outlook_synced_at: new Date().toISOString(), outlook_sync_error: null });
      if (!wantEvent) return "removed";
      b.outlook_event_id = null;
    }
    if (!wantEvent || !host) return "skipped";
    if (!(await isConnected(host))) {
      await record(b.id, { outlook_sync_error: "The planner hasn't connected Microsoft 365 yet." });
      return "skipped";
    }

    const payload = eventPayload(b, type);
    if (b.outlook_event_id) {
      try {
        await graph(host, `/me/events/${encodeURIComponent(b.outlook_event_id)}`, { method: "PATCH", json: payload });
        await record(b.id, { outlook_synced_at: new Date().toISOString(), outlook_sync_error: null });
        busyCache.clear();
        return "updated";
      } catch (e) {
        if (!(e instanceof GraphError && e.status === 404)) throw e;
        // The planner deleted it in Outlook; put it back, since the booking still stands.
      }
    }
    // transactionId makes a retried create return the same event instead of a duplicate.
    const created = await graph<{ id: string }>(host, "/me/events", { method: "POST", json: { ...payload, transactionId: `sig-booking-${b.id}` } });
    await record(b.id, { outlook_event_id: created.id, outlook_profile_id: host, outlook_synced_at: new Date().toISOString(), outlook_sync_error: null });
    busyCache.clear();
    return "created";
  } catch (e) {
    const message =
      e instanceof NotConnectedError
        ? "The planner's Microsoft 365 sign-in expired. They need to reconnect."
        : e instanceof GraphError && e.status === 403
          ? "Microsoft 365 didn't allow calendar access. The planner needs to reconnect Microsoft 365."
          : e instanceof Error
            ? e.message
            : "Outlook sync failed.";
    console.error(`[outlook] booking ${b.id}: ${message}`);
    await record(b.id, { outlook_sync_error: message.slice(0, 500) });
    return "failed";
  }
}

/** Fire-and-forget version for the booking code paths. */
export function queueOutlookSync(bookingId: string) {
  void syncBookingToOutlook(bookingId).catch((e) => console.error("[outlook] sync crashed", e));
}

/** Before a booking row is deleted: remove its Outlook event. */
export async function removeBookingFromOutlook(bookingId: string) {
  const { data, error } = await db().from("bookings").select("outlook_event_id, outlook_profile_id").eq("id", bookingId).maybeSingle();
  if (error || !data?.outlook_event_id || !data.outlook_profile_id) return;
  await removeEvent(data.outlook_profile_id, data.outlook_event_id).catch((e) => console.error("[outlook] could not remove event", e instanceof Error ? e.message : e));
  busyCache.clear();
}

/**
 * Sync a planner's upcoming bookings (after they connect, or from the "Sync now" button).
 * Covers bookings hosted by them directly and bookings on their booking pages.
 */
export async function syncUpcomingForHost(profileId: string) {
  const now = new Date().toISOString();
  const { data: emp } = await db().from("employee_profiles").select("slug").eq("profile_id", profileId).maybeSingle();
  const typeIds = new Set<string>();
  const { data: own } = await db().from("booking_types").select("id").eq("host_staff_id", profileId);
  (own ?? []).forEach((t) => typeIds.add(String(t.id)));
  if (emp?.slug) {
    const { data: page } = await db().from("booking_types").select("id").eq("host_slug", emp.slug);
    (page ?? []).forEach((t) => typeIds.add(String(t.id)));
  }
  const ids = new Set<string>();
  const { data: direct } = await db().from("bookings").select("id").eq("host_staff_id", profileId).neq("status", "canceled").gte("end_at", now).limit(500);
  (direct ?? []).forEach((r) => ids.add(String(r.id)));
  if (typeIds.size) {
    const { data: viaType } = await db()
      .from("bookings")
      .select("id, host_staff_id")
      .in("booking_type_id", Array.from(typeIds))
      .neq("status", "canceled")
      .gte("end_at", now)
      .limit(500);
    (viaType ?? []).filter((r) => !r.host_staff_id || r.host_staff_id === profileId).forEach((r) => ids.add(String(r.id)));
  }
  const counts = { created: 0, updated: 0, removed: 0, skipped: 0, failed: 0 };
  for (const id of ids) counts[await syncBookingToOutlook(id)] += 1;
  return { total: ids.size, ...counts };
}

/**
 * The planner's busy time in Outlook between two instants, as blocks the slot engine
 * understands. Events the dashboard itself put there are skipped (their bookings already
 * block). Returns [] when the planner isn't connected or Outlook can't be reached, so
 * booking keeps working on the dashboard's own calendar alone.
 */
export async function outlookBusy(
  type: Pick<BookingType, "id" | "host_slug"> & Partial<Pick<BookingType, "host_staff_id">>,
  fromIso: string,
  toIso: string,
): Promise<{ start_at: string; end_at: string; status: "confirmed" }[]> {
  try {
    const host = await resolveHostStaffId({ host_staff_id: type.host_staff_id ?? null, host_slug: type.host_slug ?? null });
    if (!host || !(await isConnected(host))) return [];
    // The planner can switch Outlook checking off on My Profile → Schedule.
    const { staffBookingSettings } = await import("@/lib/booking/schedule");
    if (!(await staffBookingSettings(host)).checkOutlook) return [];
    const blocks = await busyBlocks(host, fromIso, toIso);
    return blocks.map((x) => ({ start_at: new Date(x.start).toISOString(), end_at: new Date(x.end).toISOString(), status: "confirmed" as const }));
  } catch (e) {
    console.error("[outlook] busy lookup failed; using dashboard bookings only", e instanceof Error ? e.message : e);
    return [];
  }
}

/**
 * For the signed-in planner's own check (Settings): their Outlook busy blocks and how many
 * events Outlook returned, WITHOUT swallowing errors. Times only; never subjects.
 */
export async function checkMyBusy(profileId: string, fromIso: string, toIso: string) {
  busyCache.clear();
  const raw = await graph<{ value?: GraphEvent[] }>(
    profileId,
    `/me/calendarView?${new URLSearchParams({ startDateTime: fromIso, endDateTime: toIso, $select: "id,showAs,isCancelled,start,end", $top: "200" })}`,
    { headers: { Prefer: 'outlook.timezone="UTC"' } },
  );
  const blocks = await busyBlocks(profileId, fromIso, toIso);
  // Every calendar in the mailbox, with how many events each has in the window (names and counts only).
  const cals = await graph<{ value?: { id: string; name?: string; isDefaultCalendar?: boolean }[] }>(profileId, "/me/calendars?$select=id,name,isDefaultCalendar&$top=50");
  const calendars = await Promise.all(
    (cals.value ?? []).map(async (c) => {
      const r = await graph<{ value?: unknown[] }>(
        profileId,
        `/me/calendars/${encodeURIComponent(c.id)}/calendarView?${new URLSearchParams({ startDateTime: fromIso, endDateTime: toIso, $select: "id", $top: "200" })}`,
      ).catch(() => ({ value: [] }));
      return { name: c.name ?? "(no name)", isDefault: Boolean(c.isDefaultCalendar), events: (r.value ?? []).length };
    }),
  );
  return {
    calendars,
    eventsInOutlook: (raw.value ?? []).length,
    shownAs: (raw.value ?? []).map((e) => String(e.showAs ?? "")),
    busy: blocks.map((b) => ({ start: new Date(b.start).toISOString(), end: new Date(b.end).toISOString() })),
  };
}

type GraphEvent = { id: string; showAs?: string; isCancelled?: boolean; start: { dateTime: string }; end: { dateTime: string } };

async function busyBlocks(profileId: string, fromIso: string, toIso: string) {
  const key = `${profileId}|${fromIso}|${toIso}`;
  const hit = busyCache.get(key);
  if (hit && Date.now() - hit.at < BUSY_TTL) return hit.blocks;

  const { data: ours } = await db().from("bookings").select("outlook_event_id").eq("outlook_profile_id", profileId).not("outlook_event_id", "is", null);
  const skip = new Set((ours ?? []).map((r) => String(r.outlook_event_id)));

  const qs = new URLSearchParams({
    startDateTime: new Date(fromIso).toISOString(),
    endDateTime: new Date(toIso).toISOString(),
    $select: "id,showAs,isCancelled,start,end",
    $top: "200",
  });
  let next: string | null = `/me/calendarView?${qs}`;
  const blocks: { start: number; end: number }[] = [];
  for (let page = 0; next && page < 5; page += 1) {
    const res: { value?: GraphEvent[]; "@odata.nextLink"?: string } = await graph(profileId, next, { headers: { Prefer: 'outlook.timezone="UTC"' } });
    for (const ev of res.value ?? []) {
      if (ev.isCancelled || skip.has(ev.id)) continue;
      if (!["busy", "oof", "tentative"].includes(String(ev.showAs ?? "busy").toLowerCase())) continue;
      const start = Date.parse(`${ev.start.dateTime.replace(/Z$/, "")}Z`);
      const end = Date.parse(`${ev.end.dateTime.replace(/Z$/, "")}Z`);
      if (Number.isFinite(start) && Number.isFinite(end) && end > start) blocks.push({ start, end });
    }
    next = res["@odata.nextLink"] ?? null;
  }
  busyCache.set(key, { at: Date.now(), blocks });
  if (busyCache.size > 500) busyCache.delete(busyCache.keys().next().value!);
  return blocks;
}
