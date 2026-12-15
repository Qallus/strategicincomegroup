import { NextResponse } from "next/server";
import { errorResponse, HttpError, requireEmployee } from "@/lib/team/api";
import { refusePreview } from "@/lib/auth/look-only";
import {
  OutreachError, decideOutreach, outreachHistory, outreachOverview, runOutreach, saveTemplate, startOutreach,
} from "@/lib/booking/outreach";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Booking outreach (Dashboard → Bookings → Outreach).
 *   GET ?planner=<employee id>          clients, planners, templates
 *   GET ?history=<outreach id>          messages sent for one outreach
 *   POST { action: "start", plannerId, bookingTypeId, contactIds, timeframe: "soon"|"month", month? }
 *   POST { action: "decide", id, decision: "restart"|"stop"|"booked", note? }
 *   POST { action: "save_template", timeframe, attempt, subject, email_body, sms_body } (Admins; reset: true for the starter wording)
 *   POST { action: "run" }              send what's due. Coolify runs it hourly with CRON_SECRET
 *                                       (scripts/outreach-cron.mjs); Admins can run it too.
 * Planners see and send for their own clients; Admins for any planner.
 */
function cronAuthorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  const presented = request.headers.get("x-cron-secret") || request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() || "";
  return Boolean(secret && presented && presented === secret);
}

function fail(err: unknown) {
  if (err instanceof OutreachError) return NextResponse.json({ error: err.message }, { status: err.status });
  return errorResponse(err);
}

export async function GET(request: Request) {
  try {
    const me = await requireEmployee(request);
    const sp = new URL(request.url).searchParams;
    const history = sp.get("history");
    if (history) return NextResponse.json({ messages: await outreachHistory(me, history) });
    return NextResponse.json(await outreachOverview(me, sp.get("planner")));
  } catch (err) {
    return fail(err);
  }
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const action = String(body.action ?? "");

  if (action === "run" && cronAuthorized(request)) {
    const result = await runOutreach();
    return NextResponse.json(result, { status: result.ok ? 200 : 500 });
  }

  const refused = await refusePreview();
  if (refused) return refused;
  try {
    const me = await requireEmployee(request);
    switch (action) {
      case "start":
        return NextResponse.json(await startOutreach(me, {
          plannerId: String(body.plannerId ?? ""),
          bookingTypeId: String(body.bookingTypeId ?? ""),
          contactIds: Array.isArray(body.contactIds) ? body.contactIds.map(String) : [],
          timeframe: body.timeframe === "month" ? "month" : "soon",
          month: typeof body.month === "string" ? body.month : null,
        }));
      case "decide":
        return NextResponse.json(await decideOutreach(me, String(body.id ?? ""), String(body.decision ?? ""), typeof body.note === "string" ? body.note : null));
      case "save_template":
        return NextResponse.json({ templates: await saveTemplate(me, body) });
      case "run":
        if (!me.admin) throw new HttpError("Only an Admin can run outreach by hand.", 403);
        return NextResponse.json(await runOutreach());
      default:
        throw new HttpError("Unknown action.", 400);
    }
  } catch (err) {
    return fail(err);
  }
}
