"use client";

import * as React from "react";
import { CalendarArrowDown, CalendarPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { buildIcs, googleCalendarUrl, outlookCalendarUrl, type CalendarEvent } from "@/lib/booking/ics";
import { cn } from "@/lib/utils";

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" aria-hidden>
      <path fill="#4285F4" d="M22.5 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h5.9a5.05 5.05 0 0 1-2.19 3.31v2.75h3.54c2.07-1.91 3.25-4.72 3.25-8.09z" />
      <path fill="#34A853" d="M12 23c2.96 0 5.45-.98 7.26-2.65l-3.54-2.75c-.98.66-2.24 1.05-3.72 1.05-2.86 0-5.29-1.93-6.15-4.53H2.2v2.84A11 11 0 0 0 12 23z" />
      <path fill="#FBBC05" d="M5.85 14.12a6.6 6.6 0 0 1 0-4.24V7.04H2.2a11 11 0 0 0 0 9.92l3.65-2.84z" />
      <path fill="#EA4335" d="M12 5.35c1.61 0 3.06.55 4.2 1.64l3.14-3.14A10.5 10.5 0 0 0 12 1 11 11 0 0 0 2.2 7.04l3.65 2.84C6.71 7.28 9.14 5.35 12 5.35z" />
    </svg>
  );
}
function OutlookMark() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" aria-hidden>
      <rect x="2" y="4" width="13" height="16" rx="2" fill="#0A64D6" />
      <path fill="#fff" d="M8.5 8.2c-2 0-3.2 1.6-3.2 3.8s1.2 3.8 3.2 3.8 3.2-1.6 3.2-3.8-1.2-3.8-3.2-3.8zm0 6.1c-1 0-1.6-.9-1.6-2.3s.6-2.3 1.6-2.3 1.6.9 1.6 2.3-.6 2.3-1.6 2.3z" />
      <path fill="#2B88E8" d="M15 7h6a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1h-6z" />
    </svg>
  );
}

function AppleMark() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" aria-hidden fill="currentColor">
      <path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" />
    </svg>
  );
}

/**
 * Google / Outlook / Apple / .ics. Apple Calendar and "ICS file" both use the .ics —
 * from `icsHref` (a server URL, e.g. the manage link's ?view=ics) or built in the browser.
 */
export function AddToCalendar({ event, icsHref, className, label = "Add to your calendar", compact = false }: {
  event: CalendarEvent; icsHref?: string | null; className?: string; label?: string;
  /** Narrow places (a sidebar card): two buttons per row instead of four. */
  compact?: boolean;
}) {
  function download() {
    const blob = new Blob([buildIcs(event)], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `SIG-appointment-${event.uid}.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const icsButton = (children: React.ReactNode, aria: string) =>
    icsHref ? (
      <Button asChild variant="outline" size="sm" className="h-10 gap-1.5 px-2">
        <a href={icsHref} aria-label={aria}>{children}</a>
      </Button>
    ) : (
      <Button type="button" variant="outline" size="sm" className="h-10 gap-1.5 px-2" onClick={download} aria-label={aria}>{children}</Button>
    );

  return (
    <div className={className}>
      <p className="mb-2 flex items-center gap-2 text-sm font-semibold"><CalendarPlus className="h-4 w-4 text-gold" aria-hidden /> {label}</p>
      <div className={cn("grid grid-cols-2 gap-2", !compact && "sm:grid-cols-4")}>
        <Button asChild variant="outline" size="sm" className="h-10 gap-1.5 px-2">
          <a href={googleCalendarUrl(event)} target="_blank" rel="noopener noreferrer"><GoogleMark /> Google</a>
        </Button>
        <Button asChild variant="outline" size="sm" className="h-10 gap-1.5 px-2">
          <a href={outlookCalendarUrl(event)} target="_blank" rel="noopener noreferrer"><OutlookMark /> Outlook</a>
        </Button>
        {icsButton(<><AppleMark /> Apple</>, "Add to Apple Calendar (.ics)")}
        {icsButton(<><CalendarArrowDown className="h-4 w-4 shrink-0" aria-hidden /> ICS file</>, "Download .ics file")}
      </div>
    </div>
  );
}
