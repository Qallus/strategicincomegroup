import { NextResponse } from "next/server";
import { errorResponse, HttpError, requireEmployee, type TeamCaller } from "@/lib/team/api";
import { addStaffOverride, deleteStaffOverride, loadStaffOverrides } from "@/lib/booking/schedule";

export const dynamic = "force-dynamic";

// A staff member's personal booking overrides (days off, blocked time, extra hours).
// Their own, or anyone's for a team admin. They apply to every booking page they host.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function target(me: TeamCaller, raw: unknown): string {
  const id = typeof raw === "string" && raw ? raw : me.id;
  if (!UUID.test(id)) throw new HttpError("Unknown team member.", 400);
  if (id !== me.id && !me.admin) throw new HttpError("Only admins can change someone else's availability.", 403);
  return id;
}

export async function GET(request: Request) {
  try {
    const me = await requireEmployee(request);
    const profileId = target(me, new URL(request.url).searchParams.get("profile_id"));
    return NextResponse.json({ overrides: await loadStaffOverrides(profileId) });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    const me = await requireEmployee(request);
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const profileId = target(me, body.profile_id);
    try {
      await addStaffOverride(profileId, body, me.id);
    } catch (e) {
      throw new HttpError(e instanceof Error ? e.message : "Could not save.", 400);
    }
    return NextResponse.json({ overrides: await loadStaffOverrides(profileId) });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function DELETE(request: Request) {
  try {
    const me = await requireEmployee(request);
    const sp = new URL(request.url).searchParams;
    const profileId = target(me, sp.get("profile_id"));
    const id = sp.get("id") ?? "";
    if (!UUID.test(id)) throw new HttpError("Unknown entry.", 400);
    await deleteStaffOverride(profileId, id);
    return NextResponse.json({ overrides: await loadStaffOverrides(profileId) });
  } catch (err) {
    return errorResponse(err);
  }
}
