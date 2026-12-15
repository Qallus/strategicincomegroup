import { NextResponse } from "next/server";
import { errorMessage } from "@/lib/errors";
import { requireParticipantManager } from "@/lib/user-management/auth";
import { connectionStatus } from "@/lib/microsoft/graph";
import { checkMyBusy, syncUpcomingForHost } from "@/lib/microsoft/calendar";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET ?action=busy&days=14 — the signed-in staff member's own Outlook busy times (times only),
 * to check what blocks their booking slots. Errors are shown, not hidden.
 */
export async function GET(request: Request) {
  let actor;
  try {
    actor = await requireParticipantManager(request);
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Not allowed.";
    return NextResponse.json({ error: msg }, { status: /authentication|sign in/i.test(msg) ? 401 : 403 });
  }
  const q = new URL(request.url).searchParams;
  if (q.get("action") !== "busy") return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  const days = Math.min(Math.max(Number(q.get("days")) || 14, 1), 60);
  const from = new Date();
  const to = new Date(from.getTime() + days * 86400000);
  try {
    return NextResponse.json(await checkMyBusy(actor.id, from.toISOString(), to.toISOString()));
  } catch (e) {
    return NextResponse.json({ error: errorMessage(e), code: (e as { code?: string })?.code ?? null }, { status: 500 });
  }
}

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
