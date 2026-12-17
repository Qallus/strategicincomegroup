// Appointment approval status for the client portal: the words and colors are the same on the
// appointments page, the overview card, the notifications list and the bell. Safe in the browser.

export type ApprovalTone = "pending" | "approved" | "declined";
/** The bell's color: the most urgent unread item wins. "other" is any non-appointment notice. */
export type BellTone = ApprovalTone | "other" | "none";

export const APPROVAL = {
  pending: {
    label: "Waiting for approval",
    short: "Waiting",
    note: "Not confirmed yet. Your financial planner must approve this appointment. We'll let you know as soon as it's approved.",
    chip: "border-amber-500/50 bg-amber-500/15 text-amber-900 dark:text-amber-200",
    dot: "bg-amber-500",
    badge: "bg-amber-500 text-white",
  },
  approved: {
    label: "Approved",
    short: "Approved",
    note: "Your planner approved this appointment. It's confirmed.",
    chip: "border-emerald-600/40 bg-emerald-600/10 text-emerald-800 dark:text-emerald-300",
    dot: "bg-emerald-600",
    badge: "bg-emerald-600 text-white",
  },
  declined: {
    label: "Not approved",
    short: "Not approved",
    note: "Your planner couldn't approve this time. Please pick another time or call us.",
    chip: "border-destructive/40 bg-destructive/10 text-destructive",
    dot: "bg-destructive",
    badge: "bg-destructive text-destructive-foreground",
  },
} as const satisfies Record<ApprovalTone, { label: string; short: string; note: string; chip: string; dot: string; badge: string }>;

/** Navy for everything that isn't about an appointment's approval. */
export const OTHER_BADGE = "bg-primary text-primary-foreground";
export const bellBadge = (tone: BellTone) => (tone === "pending" || tone === "approved" || tone === "declined" ? APPROVAL[tone].badge : OTHER_BADGE);

export function toneOfNotice(kind: string): BellTone {
  if (kind === "appointment_declined") return "declined";
  if (kind === "appointment_pending") return "pending";
  if (kind === "appointment_confirmed") return "approved";
  return "other";
}
const RANK: Record<BellTone, number> = { declined: 4, pending: 3, approved: 2, other: 1, none: 0 };
export const worstTone = (tones: BellTone[]): BellTone => tones.reduce<BellTone>((a, t) => (RANK[t] > RANK[a] ? t : a), "none");

/** A meeting's approval tone, or null when approval doesn't apply (past, canceled by someone, done). */
export function meetingTone(m: { status: string; declined?: boolean; upcoming: boolean }): ApprovalTone | null {
  if (m.declined) return "declined";
  if (m.status === "pending" && m.upcoming) return "pending";
  if (m.status === "confirmed" && m.upcoming) return "approved";
  return null;
}
