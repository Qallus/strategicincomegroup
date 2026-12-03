import { after, NextResponse } from "next/server";
import { refusePreview } from "@/lib/auth/look-only";
import { errorMessage } from "@/lib/errors";
import { notReady } from "@/lib/client/documents";
import { MAX_FILE } from "@/lib/client/files";
import { staffSend, staffThread } from "@/lib/client/messages";
import { tellClient } from "@/lib/client/notices";
import { requireParticipantManager } from "@/lib/user-management/auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// One client's conversation. lib/client/messages checks that this staff member may see the client.
const denied = (e: unknown) => {
  const msg = errorMessage(e);
  return NextResponse.json({ error: msg }, { status: /authentication/i.test(msg) ? 401 : 403 });
};
const fail = (e: unknown) => NextResponse.json({ error: notReady(e) ? "Not set up yet. Run the Phase 5 SQL file in Supabase first." : errorMessage(e) }, { status: 400 });

export async function GET(request: Request) {
  let me;
  try { me = await requireParticipantManager(request); } catch (e) { return denied(e); }
  const q = new URL(request.url).searchParams;
  try {
    return NextResponse.json(await staffThread(me, q.get("id") ?? "", q.get("before")), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(request: Request) {
  const refused = await refusePreview();
  if (refused) return refused;
  let me;
  try { me = await requireParticipantManager(request); } catch (e) { return denied(e); }
  try {
    if (Number(request.headers.get("content-length") ?? 0) > MAX_FILE + 1_000_000) throw new Error("That file is over 25 MB.");
    const form = await request.formData();
    const f = form.get("file");
    if (f instanceof File && f.size > MAX_FILE) throw new Error("That file is over 25 MB.");
    const contactId = await staffSend(me, String(form.get("id") ?? ""), String(form.get("body") ?? ""), f instanceof File ? { bytes: new Uint8Array(await f.arrayBuffer()), name: f.name } : null);
    after(() => tellClient(contactId, "message"));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
