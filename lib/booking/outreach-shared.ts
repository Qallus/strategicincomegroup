// Booking outreach: types and wording shared by the server and the dashboard.

export type OutreachTimeframe = "soon" | "month";
export type OutreachStatus = "active" | "booked" | "needs_planner" | "stopped";

export type OutreachTemplate = {
  timeframe: OutreachTimeframe;
  attempt: 1 | 2 | 3;
  subject: string;
  email_body: string;
  sms_body: string;
  /** True when SIG has saved its own wording (otherwise the built-in starter wording). */
  saved?: boolean;
};

export type OutreachRow = {
  id: string;
  status: OutreachStatus;
  timeframe: OutreachTimeframe;
  target_month: string | null;
  attempts: number;
  next_attempt_at: string | null;
  last_attempt_at: string | null;
  booked_at: string | null;
  handed_back_at: string | null;
  outcome_note: string | null;
  created_at: string;
  booking_type_id: string | null;
  planner_employee_id: string;
};

export type OutreachClient = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  canEmail: boolean;
  canText: boolean;
  plannerId: string | null;
  plannerName: string | null;
  csaName: string | null;
  lastMeeting: string | null;
  nextMeeting: string | null;
  outreach: OutreachRow | null;
};

export type OutreachPlanner = {
  id: string;
  name: string;
  hasLogin: boolean;
  pages: { id: string; name: string; slug: string; maxAdvanceDays: number }[];
};

export type OutreachMessage = {
  id: string;
  attempt: number;
  channel: "email" | "sms";
  status: "sent" | "skipped" | "failed";
  to_address: string | null;
  subject: string | null;
  body: string | null;
  error: string | null;
  redtail_logged_at: string | null;
  created_at: string;
};

export type OutreachOverview = {
  planners: OutreachPlanner[];
  plannerId: string | null;
  canChoosePlanner: boolean;
  canEditTemplates: boolean;
  clients: OutreachClient[];
  templates: OutreachTemplate[];
  videoUrl: string | null;
  /** Set when the database table isn't there yet. */
  setupNeeded?: string;
};

/** Days between tries, and after the last try before it goes back to the planner. */
export const OUTREACH_GAP_DAYS = 7;
export const OUTREACH_MAX_ATTEMPTS = 3;

export const MERGE_FIELDS: { key: string; label: string }[] = [
  { key: "first_name", label: "Client's first name" },
  { key: "planner_name", label: "Planner's full name" },
  { key: "planner_first_name", label: "Planner's first name" },
  { key: "timeframe", label: "\"in the next few weeks\" or \"in March\"" },
  { key: "month", label: "The month chosen (e.g. March)" },
  { key: "booking_link", label: "Link to the planner's booking page" },
  { key: "video_link", label: "Link to the how-to-book video" },
  { key: "office_phone", label: "SIG's office phone" },
];

// Starter wording until SIG's own templates are saved (Outreach → Templates).
// Email bodies are plain text: a blank line starts a new paragraph. The booking button and the
// video link are added under the text automatically.
export const DEFAULT_TEMPLATES: OutreachTemplate[] = [
  {
    timeframe: "soon", attempt: 1,
    subject: "Let's find a time to meet, {{first_name}}",
    email_body:
      "Hi {{first_name}},\n\nI hope you're doing well. I'd like to set up a time for us to get together and review your plan.\n\nYou can pick a time that works for you on my calendar below. It only takes a minute, and there's a short video that shows you how.\n\nI look forward to seeing you.\n\n{{planner_name}}",
    sms_body: "Hi {{first_name}}, it's {{planner_first_name}} at Strategic Income Group. I'd like to set up our next meeting. Pick a time that works for you: {{booking_link}}",
  },
  {
    timeframe: "soon", attempt: 2,
    subject: "Following up: a time to meet",
    email_body:
      "Hi {{first_name}},\n\nI wanted to follow up on my note last week. I'd still love to find a time for us to meet {{timeframe}}.\n\nYou can choose a time on my calendar below, or call us at {{office_phone}} and we'll set it up for you.\n\n{{planner_name}}",
    sms_body: "",
  },
  {
    timeframe: "soon", attempt: 3,
    subject: "One more try: let's get our meeting on the calendar",
    email_body:
      "Hi {{first_name}},\n\nI haven't been able to find a time with you yet, and I want to make sure we stay on track with your plan.\n\nPlease pick a time below that suits you, or call us at {{office_phone}} if it's easier to talk it through.\n\n{{planner_name}}",
    sms_body: "Hi {{first_name}}, {{planner_first_name}} at Strategic Income Group again. I'd still like to set up our meeting. Pick a time here: {{booking_link}} or call {{office_phone}}.",
  },
  {
    timeframe: "month", attempt: 1,
    subject: "Planning ahead: our meeting in {{month}}",
    email_body:
      "Hi {{first_name}},\n\nI know it's not time for our meeting yet. However, I wanted to see if we could find a time in {{month}} for your next appointment.\n\nWould you mind picking a time in {{month}} that fits your schedule? If you need something sooner, feel free to book an earlier time.\n\n{{planner_name}}",
    sms_body: "Hi {{first_name}}, it's {{planner_first_name}} at Strategic Income Group. Could you pick a time for our {{month}} meeting? {{booking_link}}",
  },
  {
    timeframe: "month", attempt: 2,
    subject: "Following up: our meeting in {{month}}",
    email_body:
      "Hi {{first_name}},\n\nJust following up on my last note. When you have a moment, please choose a time in {{month}} for us to meet.\n\nYou can book below, or call us at {{office_phone}} and we'll find a time together.\n\n{{planner_name}}",
    sms_body: "",
  },
  {
    timeframe: "month", attempt: 3,
    subject: "Let's lock in our {{month}} meeting",
    email_body:
      "Hi {{first_name}},\n\nI'd like to make sure we have our {{month}} meeting on the calendar before the times fill up.\n\nPlease pick a time below, or call us at {{office_phone}}.\n\n{{planner_name}}",
    sms_body: "Hi {{first_name}}, {{planner_first_name}} at Strategic Income Group. Let's get our {{month}} meeting booked: {{booking_link}} or call {{office_phone}}.",
  },
];

/** Replace {{field}} with its value. Unknown fields become empty. */
export function fillTemplate(text: string, data: Record<string, string>) {
  return text.replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (_, k: string) => data[k.toLowerCase()] ?? "");
}

export function monthLabel(month: string | null, today = new Date()) {
  if (!month) return "";
  const d = new Date(`${month.slice(0, 7)}-01T12:00:00Z`);
  const sameYear = d.getUTCFullYear() === today.getUTCFullYear() || d.getUTCMonth() < today.getUTCMonth();
  return d.toLocaleDateString("en-US", { month: "long", ...(sameYear ? {} : { year: "numeric" }), timeZone: "UTC" });
}

export const STATUS_LABEL: Record<OutreachStatus, string> = {
  active: "Reaching out",
  booked: "Booked",
  needs_planner: "Needs you",
  stopped: "Stopped",
};
