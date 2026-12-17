import { APPROVAL, meetingTone } from "@/lib/client/appointment-status";
import type { MeetingCard } from "@/lib/client/types";
import { cn } from "@/lib/utils";

/** An appointment's approval status as a colored chip, with words, so color is never the only signal. */
export function ApprovalChip({ m, className }: { m: Pick<MeetingCard, "status" | "declined" | "upcoming">; className?: string }) {
  const tone = meetingTone(m);
  if (!tone) return null;
  const a = APPROVAL[tone];
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-semibold", a.chip, className)}>
      <span aria-hidden className={cn("h-2 w-2 rounded-full", a.dot)} />
      {a.label}
    </span>
  );
}
