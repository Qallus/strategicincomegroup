// SERVER ONLY (service-role client).
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { loadAvailability, loadDateOverrides } from "@/lib/booking/data";
import type { AvailabilityRule, BookingType, DateOverride } from "@/lib/booking/types";
import { DEFAULT_HOLIDAYS, holidayChoice, holidayDates, type HolidayKey } from "@/lib/booking/holidays";

// When can a booking page be booked? In order:
//   1. Weekly hours: the planner's Work schedule (My Profile → Schedule) when they've switched
//      "Use my work schedule for bookings" on; otherwise the booking page's own hours.
//   2. Office holidays (SIG's defaults, or the planner's own picks), then day overrides: the page's
//      own, plus the planner's personal ones (days off, blocked time, extra hours) for every page
//      they host. A personal "extra hours" entry opens a holiday back up for that person.
//   3. Existing bookings, and (when switched on) busy time in their Redtail calendar (Production)
//      and Outlook calendar — see loadBlockingBookings, lib/redtail/calendar.ts, lib/microsoft/calendar.ts.

const DAY_INDEX: Record<string, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
const db = () => createSupabaseAdminClient();
const missing = (e: { code?: string; message?: string } | null) =>
  Boolean(e && (e.code === "42703" || e.code === "42P01" || e.code === "PGRST204" || e.code === "PGRST205" || /booking_use_schedule|booking_check_outlook|booking_check_redtail|booking_holidays|redtail_user_id|staff_availability_overrides/.test(e.message ?? "")));

export type StaffBookingSettings = {
  profileId: string;
  useSchedule: boolean;
  checkOutlook: boolean;
  /** Redtail activities block slots (default on; only once Redtail Production is connected). */
  checkRedtail: boolean;
  /** Office holidays they're closed on (SIG's defaults until they change them). */
  holidays: HolidayKey[];
  workDays: string[];
  startTime: string | null;
  closeTime: string | null;
};

/** The dashboard login that hosts a booking page: its host, else the planner on its team page. */
export async function hostProfileId(type: Pick<BookingType, "host_staff_id" | "host_slug">): Promise<string | null> {
  if (type.host_staff_id) return type.host_staff_id;
  if (!type.host_slug) return null;
  const { data } = await db().from("employee_profiles").select("profile_id").eq("slug", type.host_slug).maybeSingle();
  return (data?.profile_id as string | null | undefined) ?? null;
}

/** A staff member's booking switches and work schedule. Defaults (schedule off, Outlook on) before the migration. */
export async function staffBookingSettings(profileId: string): Promise<StaffBookingSettings> {
  // Newest columns first; each fallback drops the columns a later migration adds.
  const selects = [
    "work_days, start_time, close_time, booking_use_schedule, booking_check_outlook, booking_check_redtail, booking_holidays",
    "work_days, start_time, close_time, booking_use_schedule, booking_check_outlook",
    "work_days, start_time, close_time",
  ];
  let row: Record<string, unknown> | null = null;
  for (const cols of selects) {
    const r = await db().from("employee_profiles").select(cols).eq("profile_id", profileId).maybeSingle();
    if (r.error && missing(r.error)) continue;
    row = (r.data as Record<string, unknown> | null) ?? null;
    break;
  }
  return {
    profileId,
    useSchedule: row?.booking_use_schedule === true,
    checkOutlook: row?.booking_check_outlook !== false,
    checkRedtail: row?.booking_check_redtail !== false,
    holidays: holidayChoice(row?.booking_holidays ?? null),
    workDays: Array.isArray(row?.work_days) ? (row!.work_days as string[]) : [],
    startTime: typeof row?.start_time === "string" ? (row.start_time as string).slice(0, 5) : null,
    closeTime: typeof row?.close_time === "string" ? (row.close_time as string).slice(0, 5) : null,
  };
}

/** True when the work schedule is switched on AND complete enough to book against. */
export const scheduleApplies = (s: StaffBookingSettings) =>
  s.useSchedule && s.workDays.length > 0 && Boolean(s.startTime && s.closeTime && s.startTime < s.closeTime);

export type StaffOverride = {
  id: string;
  profile_id: string;
  override_date: string;
  is_available: boolean;
  start_time: string | null;
  end_time: string | null;
  note: string | null;
};

/** A person's upcoming overrides (today on). [] before the migration. */
export async function loadStaffOverrides(profileId: string): Promise<StaffOverride[]> {
  const { data, error } = await db()
    .from("staff_availability_overrides")
    .select("id, profile_id, override_date, is_available, start_time, end_time, note")
    .eq("profile_id", profileId)
    .gte("override_date", new Date(Date.now() - 86400000).toISOString().slice(0, 10))
    .order("override_date")
    .order("start_time", { nullsFirst: true });
  if (error) {
    if (missing(error)) return [];
    throw new Error(error.message);
  }
  return ((data ?? []) as StaffOverride[]).map((o) => ({ ...o, start_time: o.start_time?.slice(0, 5) ?? null, end_time: o.end_time?.slice(0, 5) ?? null }));
}

/** Weekly hours + day overrides for a booking page, with the planner's schedule and overrides applied. */
export async function loadEffectiveAvailability(type: BookingType): Promise<{
  rules: AvailabilityRule[];
  overrides: DateOverride[];
  source: "work_schedule" | "page";
}> {
  const [pageRules, pageOverrides, host] = await Promise.all([loadAvailability(type.id), loadDateOverrides(type.id), hostProfileId(type)]);
  if (!host) return { rules: pageRules, overrides: [...holidayOverrides(type.id, DEFAULT_HOLIDAYS), ...pageOverrides], source: "page" };

  const [settings, personal] = await Promise.all([staffBookingSettings(host), loadStaffOverrides(host)]);
  // A personal "extra hours" entry on a holiday means they're working it: drop that holiday.
  const working = new Set(personal.filter((o) => o.is_available).map((o) => o.override_date));
  const overrides: DateOverride[] = [
    ...holidayOverrides(type.id, settings.holidays).filter((o) => !working.has(o.override_date)),
    ...pageOverrides,
    ...personal.map((o) => ({ ...o, booking_type_id: type.id })),
  ];
  if (!scheduleApplies(settings)) return { rules: pageRules, overrides, source: "page" };

  const rules: AvailabilityRule[] = settings.workDays
    .filter((d) => d in DAY_INDEX)
    .map((d) => ({
      id: `schedule-${d}`,
      booking_type_id: type.id,
      day_of_week: DAY_INDEX[d],
      start_time: settings.startTime!,
      end_time: settings.closeTime!,
      is_active: true,
    }));
  return { rules, overrides, source: "work_schedule" };
}

/** Holidays as whole-day closures, from today through the next 13 months. */
function holidayOverrides(typeId: string, keys: HolidayKey[]): DateOverride[] {
  const today = new Date().toISOString().slice(0, 10);
  const until = new Date(Date.now() + 400 * 86_400_000).toISOString().slice(0, 10);
  return holidayDates(keys, today, until).map((h) => ({
    id: `holiday-${h.key}-${h.date}`, booking_type_id: typeId, override_date: h.date,
    is_available: false, start_time: null, end_time: null, note: h.name,
  }));
}

// ── Overrides: create / delete ──────────────────────────────────────────────
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export async function addStaffOverride(profileId: string, input: Record<string, unknown>, actorId: string): Promise<StaffOverride> {
  const kind = String(input.kind ?? "");
  const date = String(input.date ?? "");
  if (!DATE.test(date) || Number.isNaN(Date.parse(`${date}T12:00:00Z`))) throw new Error("Choose a date.");
  if (date < new Date(Date.now() - 86400000).toISOString().slice(0, 10)) throw new Error("That date has passed.");
  const note = String(input.note ?? "").trim().slice(0, 200) || null;
  let row: Record<string, unknown>;
  if (kind === "day_off") {
    row = { is_available: false, start_time: null, end_time: null };
  } else if (kind === "block" || kind === "extra") {
    const start = String(input.start ?? "");
    const end = String(input.end ?? "");
    if (!TIME.test(start) || !TIME.test(end)) throw new Error("Choose a start and end time.");
    if (end <= start) throw new Error("The end time must be after the start time.");
    row = { is_available: kind === "extra", start_time: start, end_time: end };
  } else {
    throw new Error("Choose day off, block time or extra hours.");
  }
  const { data, error } = await db()
    .from("staff_availability_overrides")
    .insert({ profile_id: profileId, override_date: date, note, created_by: actorId, ...row })
    .select("id, profile_id, override_date, is_available, start_time, end_time, note")
    .single();
  if (error) {
    if (missing(error)) throw new Error("Run supabase/migrations/202612150420_staff_availability.sql first.");
    throw new Error(error.message);
  }
  return data as StaffOverride;
}

export async function deleteStaffOverride(profileId: string, id: string) {
  const { error } = await db().from("staff_availability_overrides").delete().eq("id", id).eq("profile_id", profileId);
  if (error) throw new Error(error.message);
}
