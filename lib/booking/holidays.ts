// Office holidays for booking availability. Pure (no server imports): used by the slot engine and the
// profile picker. Each holiday can close more than one day (Thanksgiving: Wed–Fri). Fixed-date holidays
// that land on a weekend close the observed weekday instead (Sat → Fri, Sun → Mon), like federal holidays.

export type HolidayKey =
  | "new_years_day" | "mlk_day" | "presidents_day" | "good_friday" | "memorial_day" | "juneteenth"
  | "independence_day" | "labor_day" | "columbus_day" | "veterans_day" | "thanksgiving"
  | "christmas_eve" | "christmas_day" | "new_years_eve";

export type HolidayDef = {
  key: HolidayKey;
  name: string;
  /** Shown under the name, e.g. "Wed–Fri". */
  detail: string;
  /** Closed for everyone unless they untick it. */
  defaultOn: boolean;
  /** Extra search words. */
  keywords?: string;
  dates: (year: number) => string[];
};

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
};
const dow = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();
/** nth weekday (0=Sun) of a month; n = -1 for the last one. */
function nthWeekday(y: number, m: number, weekday: number, n: number): number {
  if (n > 0) return 1 + ((weekday - dow(y, m, 1) + 7) % 7) + (n - 1) * 7;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return last - ((dow(y, m, last) - weekday + 7) % 7);
}
/** Fixed date, moved to the weekday it's observed on. */
function observed(y: number, m: number, d: number): string {
  const w = dow(y, m, d);
  return w === 6 ? iso(y, m, d - 1) : w === 0 ? iso(y, m, d + 1) : iso(y, m, d);
}
/** Weekday only (no observed day). */
const weekdayOnly = (y: number, m: number, d: number) => (dow(y, m, d) % 6 === 0 ? [] : [iso(y, m, d)]);
/** Easter Sunday (Anonymous Gregorian algorithm). */
function easter(y: number): [number, number] {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  return [Math.floor((h + l - 7 * m + 114) / 31), ((h + l - 7 * m + 114) % 31) + 1];
}

export const HOLIDAYS: HolidayDef[] = [
  { key: "new_years_day", name: "New Year’s Day", detail: "Jan 1", defaultOn: true, keywords: "new year january", dates: (y) => [observed(y, 1, 1)] },
  { key: "mlk_day", name: "Martin Luther King Jr. Day", detail: "3rd Monday in January", defaultOn: true, keywords: "mlk", dates: (y) => [iso(y, 1, nthWeekday(y, 1, 1, 3))] },
  { key: "presidents_day", name: "Presidents’ Day", detail: "3rd Monday in February", defaultOn: true, keywords: "washington", dates: (y) => [iso(y, 2, nthWeekday(y, 2, 1, 3))] },
  {
    key: "good_friday", name: "Easter (Good Friday)", detail: "Friday before Easter Sunday", defaultOn: true, keywords: "easter good friday spring",
    dates: (y) => { const [m, d] = easter(y); return [iso(y, m, d - 2)]; },
  },
  { key: "memorial_day", name: "Memorial Day", detail: "Last Monday in May", defaultOn: true, dates: (y) => [iso(y, 5, nthWeekday(y, 5, 1, -1))] },
  { key: "juneteenth", name: "Juneteenth", detail: "June 19", defaultOn: true, dates: (y) => [observed(y, 6, 19)] },
  { key: "independence_day", name: "Independence Day", detail: "July 4", defaultOn: true, keywords: "fourth of july 4th", dates: (y) => [observed(y, 7, 4)] },
  { key: "labor_day", name: "Labor Day", detail: "1st Monday in September", defaultOn: true, dates: (y) => [iso(y, 9, nthWeekday(y, 9, 1, 1))] },
  { key: "columbus_day", name: "Columbus Day / Indigenous Peoples’ Day", detail: "2nd Monday in October", defaultOn: true, keywords: "indigenous", dates: (y) => [iso(y, 10, nthWeekday(y, 10, 1, 2))] },
  { key: "veterans_day", name: "Veterans Day", detail: "November 11", defaultOn: true, dates: (y) => [observed(y, 11, 11)] },
  {
    key: "thanksgiving", name: "Thanksgiving", detail: "Wed–Fri", defaultOn: true, keywords: "black friday november",
    dates: (y) => { const d = nthWeekday(y, 11, 4, 4); return [iso(y, 11, d - 1), iso(y, 11, d), iso(y, 11, d + 1)]; },
  },
  { key: "christmas_eve", name: "Christmas Eve", detail: "Dec 24 (weekdays)", defaultOn: false, keywords: "xmas december", dates: (y) => weekdayOnly(y, 12, 24) },
  { key: "christmas_day", name: "Christmas Day", detail: "Dec 25", defaultOn: true, keywords: "xmas december", dates: (y) => [observed(y, 12, 25)] },
  { key: "new_years_eve", name: "New Year’s Eve", detail: "Dec 31 (weekdays)", defaultOn: false, keywords: "december", dates: (y) => weekdayOnly(y, 12, 31) },
];

export const HOLIDAY_KEYS = HOLIDAYS.map((h) => h.key);
export const DEFAULT_HOLIDAYS: HolidayKey[] = HOLIDAYS.filter((h) => h.defaultOn).map((h) => h.key);
export const isHolidayKey = (k: unknown): k is HolidayKey => typeof k === "string" && (HOLIDAY_KEYS as string[]).includes(k);

/** A saved choice, or SIG's defaults when nothing has been saved (null). Unknown keys are dropped. */
export const holidayChoice = (saved: unknown): HolidayKey[] =>
  Array.isArray(saved) ? saved.filter(isHolidayKey) : DEFAULT_HOLIDAYS;

/** Every closed date (YYYY-MM-DD) for the chosen holidays between two dates, inclusive. */
export function holidayDates(keys: HolidayKey[], fromDate: string, toDate: string): { date: string; key: HolidayKey; name: string }[] {
  const out: { date: string; key: HolidayKey; name: string }[] = [];
  const y0 = Number(fromDate.slice(0, 4)), y1 = Number(toDate.slice(0, 4));
  // New Year's Day can be observed on Dec 31 of the year before, so look one year ahead.
  for (let y = y0; y <= y1 + 1; y++) {
    for (const h of HOLIDAYS) {
      if (!keys.includes(h.key)) continue;
      for (const date of h.dates(y)) if (date >= fromDate && date <= toDate) out.push({ date, key: h.key, name: h.name });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** The next time each holiday closes the office (for the picker). */
export function nextHolidayDates(today: string): Record<HolidayKey, string[]> {
  const y = Number(today.slice(0, 4));
  const out = {} as Record<HolidayKey, string[]>;
  for (const h of HOLIDAYS) {
    const upcoming = [...h.dates(y), ...h.dates(y + 1)].filter((d) => d >= today);
    const firstYear = upcoming[0]?.slice(0, 4);
    out[h.key] = h.key === "thanksgiving" ? upcoming.filter((d) => d.slice(0, 4) === firstYear) : upcoming.slice(0, 1);
  }
  return out;
}
