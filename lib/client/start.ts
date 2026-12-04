import "server-only";
import type { ChecklistItem } from "@/lib/dashboard/data/insights";
import { db, ok } from "./admin";
import { pagesOff } from "./layouts";
import { clientMeetings } from "./meetings";
import { clientProfile } from "./plan";
import { clientTasks } from "./tasks";

// The client's "Get started" checklist. contactId always comes from the login.

export type StartCard = { items: ChecklistItem[]; done: number; total: number };
const NEEDED: [string, string][] = [["phone", "phone"], ["email", "email"], ["address_line_1", "street address"], ["city", "city"], ["state", "state"], ["zip_code", "ZIP code"]];

/** One step that can't be checked must not hide the rest. */
const safe = <T>(p: Promise<T>, other: T): Promise<T> => p.catch((e) => {
  console.error("[client start]", e instanceof Error ? e.message : e);
  return other;
});
type Counted = PromiseLike<{ count: number | null; error: { message: string } | null }>;
const some = async (q: Counted) => {
  const { count, error } = await q;
  if (error) throw new Error(error.message);
  return (count ?? 0) > 0;
};

export async function clientStart(contactId: string): Promise<StartCard> {
  const head = { count: "exact" as const, head: true };
  const a = ok(await db().from("client_accounts").select("id,profile_id").eq("contact_id", contactId).maybeSingle());
  const [off, profile, meetings, tasks, push, choice, wrote, own] = await Promise.all([
    pagesOff(),
    safe(clientProfile(contactId), null),
    safe(clientMeetings(contactId), []),
    safe(clientTasks(contactId), null),
    a?.profile_id ? safe(some(db().from("push_subscriptions").select("id", head).eq("user_id", a.profile_id)), false) : false,
    safe(some(db().from("client_alert_choices").select("contact_id", head).eq("contact_id", contactId).eq("is_on", true)), false),
    safe(some(db().from("client_messages").select("id", head).eq("contact_id", contactId).eq("sender_type", "client")), false),
    a ? safe(some(db().from("client_layouts").select("source", head).eq("account_id", a.id).eq("source", "client")), false) : false,
  ]);
  const items: ChecklistItem[] = [];
  if (profile) {
    // A change SIG hasn't approved yet still counts: the client did their part.
    const asked = profile.requests?.find((r) => r.status === "open")?.changes ?? {};
    const missing = NEEDED.filter(([k]) => !profile.values[k] && !asked[k]).map(([, label]) => label);
    if (profile.photo.ready && !profile.photo.src) missing.unshift("photo");
    items.push({ key: "profile", label: "Complete your profile", detail: missing.length ? `Still needed: ${missing.join(", ")}` : "Everything is filled in.", done: !missing.length, href: "/client/profile" });
  }
  if (!off.includes("appointments")) items.push({ key: "meeting", label: "Schedule your appointment", detail: "Book a time with your planner.", done: meetings.some((m) => m.status !== "canceled"), href: "/client/appointments?book=1" });
  items.push({ key: "alerts", label: "Turn on notifications", detail: "Choose how SIG reaches you.", done: push || choice, href: "/client/settings?tab=notifications" });
  if (!off.includes("messages")) items.push({ key: "message", label: "Say hello to your team", detail: "Send your first message.", done: wrote, href: "/client/messages" });
  if (!off.includes("tasks") && tasks?.length) {
    const open = tasks.filter((t) => t.status === "open").length;
    items.push({ key: "tasks", label: "Finish your to-dos", detail: open ? `${open} left to do` : "Nothing left to do.", done: !open, href: "/client/tasks" });
  }
  items.push({ key: "layout", label: "Make this page yours", detail: "Pick the cards you want to see.", done: own, action: "wizard" });
  return { items, done: items.filter((i) => i.done).length, total: items.length };
}

export const SAMPLE_START: StartCard = {
  done: 2, total: 5,
  items: [
    { key: "profile", label: "Complete your profile", detail: "Still needed: photo", done: false, href: "/client/profile" },
    { key: "meeting", label: "Schedule your appointment", detail: "Book a time with your planner.", done: true, href: "/client/appointments?book=1" },
    { key: "alerts", label: "Turn on notifications", detail: "Choose how SIG reaches you.", done: false, href: "/client/settings?tab=notifications" },
    { key: "message", label: "Say hello to your team", detail: "Send your first message.", done: true, href: "/client/messages" },
    { key: "layout", label: "Make this page yours", detail: "Pick the cards you want to see.", done: false, action: "wizard" },
  ],
};
