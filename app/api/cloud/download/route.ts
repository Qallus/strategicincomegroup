import { NextResponse } from "next/server";
import { requireParticipantManager } from "@/lib/user-management/auth";
import { downloadUrl } from "@/lib/cloud/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** GET /api/cloud/download?drive=&item= → redirect to Microsoft's short-lived download URL. */
export async function GET(request: Request) {
  let actor;
  try {
    actor = await requireParticipantManager(request);
  } catch {
    return NextResponse.json({ error: "Sign in to the dashboard first." }, { status: 401 });
  }
  const q = new URL(request.url).searchParams;
  const drive = q.get("drive");
  const item = q.get("item");
  if (!drive || !item) return NextResponse.json({ error: "drive and item are required." }, { status: 400 });
  try {
    return NextResponse.redirect(await downloadUrl(actor.id, drive, item));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Download failed." }, { status: 400 });
  }
}
