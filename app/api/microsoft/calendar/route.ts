import { NextResponse } from "next/server";
import { errorMessage } from "@/lib/errors";
import { requireParticipantManager } from "@/lib/user-management/auth";
import { connectionStatus } from "@/lib/microsoft/graph";
import { syncUpcomingForHost } from "@/lib/microsoft/calendar";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST { action: "sync" } — put the signed-in staff member's upcoming bookings on their own
 * Outlook calendar (new ones added, changed ones updated). Safe to run any number of times.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  let actor;
  try {
    actor = await requireParticipantManager(request, typeof body.actionToken === "string" ? body.actionToken : null);
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Not allowed.";
    return NextResponse.json({ error: msg }, { status: /authentication|sign in/i.test(msg) ? 401 : 403 });
  }
  if (body.action !== "sync") return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  try {
    const status = await connectionStatus(actor.id);
    if (!status.connected) return NextResponse.json({ error: "Connect Microsoft 365 first." }, { status: 409 });
    if (!status.features.calendar) return NextResponse.json({ error: "Reconnect Microsoft 365 to allow calendar access." }, { status: 409 });
    return NextResponse.json(await syncUpcomingForHost(actor.id));
  } catch (e) {
    return NextResponse.json({ error: errorMessage(e) }, { status: 500 });
  }
}
