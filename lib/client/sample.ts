import "server-only";
import type { WidgetDataResult } from "@/lib/dashboard/types";
import { CONTACT, PHASES, SOLUTIONS } from "@/lib/public-site/site-data";
import { getTeamMember } from "@/lib/public-site/team";
import { clientArticles, clientEvents, publicSeed } from "./cards";
import { SAMPLE_START } from "./start";
import type { AlertSettings } from "./alert-topics";
import type { ClientNotice, ClientDoc, ClientMessage, ClientProfile, ClientTask, MeetingCard, PlanPage, TeamCard } from "./types";

// Made-up client for "View as Client". Nothing here reads a client's record;
// events and articles are the same ones on the public site.
export const NOBODY = "00000000-0000-0000-0000-000000000000";
const days = (n: number) => new Date(Date.now() + n * 86_400_000);
const date = (n: number) => days(n).toLocaleDateString("en-CA", { timeZone: "America/Phoenix" });

export const SAMPLE_NAME = "Pat";
// The sample planner and CSA are real SIG staff from the public team page, so the preview shows a real photo.
const laurie = getTeamMember("laurie-simons")!;
const bree = getTeamMember("bree-sigler")!;
const PLANNER = `${laurie.name}, ${laurie.credentials}`;
export const sampleTeam: TeamCard[] = [
  { role: "planner", name: PLANNER, title: laurie.title, photo: laurie.photo, phone: CONTACT.phone, email: CONTACT.email, bookingHref: laurie.booking ?? null,
    office: laurie.office ?? null, about: laurie.history[0] ?? null, hobbies: laurie.hobbies ?? null, profileHref: `/team/${laurie.slug}` },
  { role: "csa", name: bree.name, title: bree.title, photo: bree.photo, phone: CONTACT.phone, email: CONTACT.email, bookingHref: null, office: bree.office ?? null, profileHref: `/team/${bree.slug}` },
];
export function sampleMeeting(): MeetingCard {
  const start = days(9);
  start.setUTCHours(17, 0, 0, 0);
  return { id: NOBODY, reference: "SAMPLE", name: "Annual review", host: laurie.name, start: start.toISOString(), end: new Date(+start + 3_600_000).toISOString(), timezone: "America/Phoenix", where: "SIG office", status: "pending", upcoming: true, canChange: true, cutoff: days(8).toISOString(), maxAdvanceDays: 60 };
}
export const sampleMessages = (): ClientMessage[] => [
  { id: "1", from: "client", name: SAMPLE_NAME, body: "Is my review still on for next week?", at: days(-1).toISOString(), file: null },
  { id: "2", from: "staff", name: bree.name, body: "Yes, it is. We look forward to seeing you.", at: days(-0.9).toISOString(), file: null },
];
const doc = (id: string, title: string, category: string, from: string, ago: number, isNew = false): ClientDoc => ({ id, title, fileName: `${title}.pdf`, category, size: 480_000, at: days(-ago).toISOString(), from, isNew });
export const sampleDocs = () => [doc("1", "Quarterly statement", "statements", "SIG", 2, true), doc("2", "Your financial plan", "plan", "SIG", 20), doc("3", "Tax return", "taxes", "You", 30)];
export const sampleTasks = (): ClientTask[] => [
  { id: "1", title: "Upload your tax return", details: "Please include every page.", due: date(12), wantsFile: true, status: "open", doneAt: null },
  { id: "2", title: "Check your beneficiaries", details: null, due: date(20), wantsFile: false, status: "open", doneAt: null },
  { id: "3", title: "Confirm your address", details: null, due: null, wantsFile: false, status: "done", doneAt: days(-5).toISOString() },
];

export const sampleProfile = (): ClientProfile => ({
  name: `${SAMPLE_NAME} Sample`, values: { phone: "(480) 555-0100", email: "pat@example.com", address_line_1: "100 Example St", city: "Chandler", state: "AZ", zip_code: "85224" }, family: ["Lee Sample"], requests: [], photo: { ready: true, src: null },
});

export const sampleSettings: AlertSettings = { ready: true, email: true, choices: {}, texts: { phone: "(480) 555-0100", on: true, stopped: false, alerts: false } };

export const samplePlan = (): PlanPage => ({
  phase: 2, nextReview: date(45), services: SOLUTIONS.slice(0, 3).map((s) => s.href), phaseInfo: PHASES[1],
  past: [{ id: "1", name: "Annual review", host: laurie.name, start: days(-320).toISOString(), timezone: "America/Phoenix" }],
});

export async function samplePortalSeed(): Promise<Record<string, WidgetDataResult>> {
  const ok = (data: unknown): WidgetDataResult => ({ ok: true, data });
  const [events, articles, live] = await Promise.all([clientEvents(NOBODY).catch(() => []), clientArticles().catch(() => []), publicSeed()]);
  return {
    ...live, "c_start:{}": ok(SAMPLE_START),
    "c_team:{}": ok(sampleTeam), "c_meeting:{}": ok(sampleMeeting()), "c_events:{}": ok(events), "c_articles:{}": ok(articles),
    "c_messages:{}": ok({ unread: 1, last: { name: bree.name, body: sampleMessages()[1].body, at: sampleMessages()[1].at } }),
    "c_review:{}": ok({ next: date(45) }),
    "c_tasks:{}": ok(sampleTasks().filter((t) => t.status === "open")), "c_documents:{}": ok(sampleDocs().filter((d) => d.from !== "You")),
  };
}

/** The bell for the sample client: one appointment waiting for approval. */
export const sampleCounts = { unread: 1, messages: 0, pending: 1, tone: "pending" as const };
export function sampleNotices(): ClientNotice[] {
  return [
    { id: "n1", kind: "appointment_pending", title: "Your appointment request is waiting for your planner's approval", href: "/client/appointments", read: false, at: days(0).toISOString() },
    { id: "n2", kind: "appointment_confirmed", title: "Your appointment is approved and confirmed", href: "/client/appointments", read: true, at: days(-30).toISOString() },
    { id: "n3", kind: "appointment_declined", title: "Your planner couldn't approve that time. Please pick another.", href: "/client/appointments", read: true, at: days(-32).toISOString() },
    { id: "n4", kind: "message", title: "You have a new message from SIG", href: "/client/messages", read: true, at: days(-35).toISOString() },
  ];
}
