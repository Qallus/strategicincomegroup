import type { BookingStatus, IntakeQuestion, RegistrationStatus } from "@/lib/booking/types";

export type TeamRole = "planner" | "csa";
export type TeamChoice = { employeeId: string; name: string; source: "staff" | "redtail" } | null;

export type PortalClient = {
  id: string;
  contactId: string;
  name: string;
  email: string | null;
  status: "invited" | "active" | "paused";
  isTest: boolean;
  invite: "sent" | "expired" | "failed" | "revoked" | null;
  inviteSentAt: string | null;
  termsAcceptedAt: string | null;
  lastSeenAt: string | null;
  planner: TeamChoice;
  csa: TeamChoice;
  household: { id: string; name: string; members: { contactId: string; name: string; relationship: string | null }[] } | null;
  createdAt: string;
  /** Their message is the last one, so they're waiting for an answer. */
  waitingSince: string | null;
  /** They asked SIG to change their details. */
  wantsChange: boolean;
  /** Their photo's version, if they added one. */
  photo: string | null;
};

export type PortalEmployee = { id: string; name: string; title: string | null; hasLogin: boolean };
export type PortalData = {
  clients: PortalClient[];
  employees: PortalEmployee[];
  aliases: { name: string; employeeId: string | null }[];
  settings: { enabled: boolean; termsBody: string; termsVersion: number; textAlerts: boolean | null; pagesOff: string[] };
  canInvite: boolean;
  canConfigure: boolean;
};
export type AuditRow = { id: number; action: string; actor: string; details: Record<string, unknown>; at: string };

export type TeamCard = {
  role: TeamRole; name: string; title: string | null; photo: string | null; phone: string | null; email: string | null; bookingHref: string | null;
  /** From their public team page, for My Team. */
  office?: string | null; about?: string | null; hobbies?: string | null; profileHref?: string | null;
};
export type EventCard = { id: string; title: string; startAt: string; timezone: string; place: string; mine: string | null };
export type ArticleCard = { title: string; href: string; date: string; minutes: number; image: string | null; excerpt: string };

export type MeetingCard = {
  id: string; reference: string; name: string; host: string; start: string; end: string; timezone: string; where: string;
  status: BookingStatus; upcoming: boolean; canChange: boolean; cutoff: string; maxAdvanceDays: number;
  /** The planner turned this request down. */
  declined?: boolean;
};
export type BookableMeeting = {
  id: string; name: string; description: string | null; minutes: number; host: string; where: string; timezone: string; maxAdvanceDays: number; questions: IntakeQuestion[];
  /** The planner must approve a booking before it's confirmed. */
  needsApproval: boolean;
};
export type ClientEvent = {
  id: string; slug: string; title: string; summary: string | null; image: string | null; start: string; end: string | null; timezone: string; place: string;
  past: boolean; canceled: boolean; price: number; maxParty: number; questions: IntakeQuestion[]; joinable: boolean; needsSignUp: boolean; full: boolean;
  mine: { id: string; status: RegistrationStatus; people: number; canCancel: boolean } | null;
  joinUrl: string | null; note: string | null;
};
/** Meetings and sign-ups that may belong to a client, for staff to confirm. */
export type PossibleMatch = { kind: "meeting" | "event"; id: string; title: string; start: string; name: string; email: string | null; linked: boolean };

export type ClientDoc = { id: string; title: string; fileName: string; category: string; size: number; at: string; from: string; isNew: boolean };
export type StaffDoc = { id: string; title: string; fileName: string; category: string; size: number; at: string; source: "staff" | "client" | "cloud"; scanned: boolean; sharedWith: string[]; opened: boolean };
export type DocCard = { id: string; title: string; category: string; at: string; isNew: boolean };
export type ClientTask = { id: string; title: string; details: string | null; due: string | null; wantsFile: boolean; status: "open" | "done" | "canceled"; doneAt: string | null };

export type ClientNotice = { id: string; kind: string; title: string; href: string; read: boolean; at: string };
export type ClientMessage = { id: string; from: "client" | "staff"; name: string; body: string; at: string; file: { id: string | null; title: string } | null };
export type MessagePage = { messages: ClientMessage[]; more: boolean };
export type MessageCard = { unread: number; last: { name: string; body: string; at: string } | null };

/** phase: 1 to 3. services: page links from the public site. */
export type ClientPlan = { phase: number | null; nextReview: string | null; services: string[] };
export type PlanPage = ClientPlan & {
  phaseInfo: { n: string; name: string; tagline: string; href: string } | null;
  past: { id: string; name: string; host: string; start: string; timezone: string }[];
};
export type ReviewCard = { next: string | null };
export type ChangeRequest = { id: string; changes: Record<string, string>; note: string; status: "open" | "done" | "declined" | "canceled"; reply: string; at: string; decidedAt: string | null };
/** requests is null until the database is ready. */
export type ClientProfile = { name: string; values: Record<string, string>; family: string[]; requests: ChangeRequest[] | null; photo: { ready: boolean; src: string | null } };
export type StaffPlan = { plan: ClientPlan; current: Record<string, string>; inRedtail: boolean; requests: ChangeRequest[] };
