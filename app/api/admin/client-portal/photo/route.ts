import { NextResponse } from "next/server";
import { ClientApiError } from "@/lib/client/guard";
import { staffRead, staffRemove } from "@/lib/client/photos";
import { errorMessage } from "@/lib/errors";
import { requireParticipantManager } from "@/lib/user-management/auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// One client's photo. lib/client/photos checks that this staff member may see the client.
const denied = (e: unknown) => {
  const msg = errorMessage(e);
  return NextResponse.json({ error: msg }, { status: /authentication/i.test(msg) ? 401 : 403 });
};
const id = (request: Request) => new URL(request.url).searchParams.get("id") ?? "";

export async function GET(request: Request) {
  let me;
  try { me = await requireParticipantManager(request); } catch (e) { return denied(e); }
  try {
    return new Response((await staffRead(me, id(request))) as BodyInit, { headers: { "content-type": "image/webp", "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
  } catch (e) {
    return NextResponse.json({ error: errorMessage(e) }, { status: e instanceof ClientApiError ? e.status : 400 });
  }
}

export async function DELETE(request: Request) {
  let me;
  try { me = await requireParticipantManager(request); } catch (e) { return denied(e); }
  try {
    await staffRemove(me, id(request));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: errorMessage(e) }, { status: 400 });
  }
}
