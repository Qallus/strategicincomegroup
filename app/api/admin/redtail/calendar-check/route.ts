import { NextResponse } from "next/server";
import { errorMessage } from "@/lib/errors";
import { redtailCalendarCheck } from "@/lib/redtail/calendar";
import { requireSuperAdmin } from "@/lib/user-management/auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Super Admin: after Redtail Production is connected, confirm the calendar read works.
// Returns counts, staff ↔ Redtail login matches and field NAMES only (no subjects, notes or clients).
export async function GET(request: Request) {
  try {
    await requireSuperAdmin(request);
  } catch (e) {
    const msg = errorMessage(e);
    return NextResponse.json({ error: msg }, { status: /authentication/i.test(msg) ? 401 : 403 });
  }
  try {
    return NextResponse.json(await redtailCalendarCheck(), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("[redtail calendar-check]", e);
    return NextResponse.json({ error: /not set/.test(errorMessage(e)) ? errorMessage(e) : "Redtail didn't answer. Please try again." }, { status: 400 });
  }
}
