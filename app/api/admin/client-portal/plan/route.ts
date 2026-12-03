import { after, NextResponse } from "next/server";
import { errorMessage } from "@/lib/errors";
import { notReady } from "@/lib/client/documents";
import { tellClient } from "@/lib/client/notices";
import { decideChange, savePlan, staffPlan } from "@/lib/client/plan";
import { requireParticipantManager } from "@/lib/user-management/auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// One client's plan and change requests. lib/client/plan checks that this staff member may see the client.
const denied = (e: unknown) => {
  const msg = errorMessage(e);
  return NextResponse.json({ error: msg }, { status: /authentication/i.test(msg) ? 401 : 403 });
};
const fail = (e: unknown) => NextResponse.json({ error: notReady(e) ? "Not set up yet. Run the Phase 6 SQL file in Supabase first." : errorMessage(e) }, { status: 400 });

export async function GET(request: Request) {
  let me;
  try { me = await requireParticipantManager(request); } catch (e) { return denied(e); }
  try {
    return NextResponse.json(await staffPlan(me, new URL(request.url).searchParams.get("id") ?? ""), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(request: Request) {
  let me;
  try { me = await requireParticipantManager(request); } catch (e) { return denied(e); }
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const s = (k: string) => (typeof b[k] === "string" ? (b[k] as string) : "");
  try {
    if (b.action === "save") await savePlan(me, s("id"), { phase: b.phase, nextReview: s("nextReview"), services: b.services });
    else if (b.action === "decide") {
      const contactId = await decideChange(me, s("id"), s("requestId"), b.done === true, b.checked === true, s("reply"));
      after(() => tellClient(contactId, "profile"));
    } else throw new Error("Unknown action.");
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
