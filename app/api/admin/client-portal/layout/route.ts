import { NextResponse } from "next/server";
import { LayoutConflict, resetStaffLayout, saveStaffLayout } from "@/lib/client/layouts";
import { errorMessage } from "@/lib/errors";
import { requireParticipantManager } from "@/lib/user-management/auth";

// Staff editing a client layout. ?id=<account> = one client; no id = SIG's default.
// Who may edit which is enforced in lib/client/layouts.
const fail = (e: unknown) =>
  e instanceof LayoutConflict
    ? NextResponse.json({ error: "Someone else changed this layout. Refresh the page to see it." }, { status: 409 })
    : NextResponse.json({ error: errorMessage(e) }, { status: /authentication/i.test(errorMessage(e)) ? 401 : 400 });
const idOf = (request: Request) => new URL(request.url).searchParams.get("id") || null;

export async function PUT(request: Request) {
  try {
    const b = (await request.json().catch(() => ({}))) as { layout?: unknown; locked?: unknown; version?: unknown; actionToken?: string };
    const me = await requireParticipantManager(request, b.actionToken);
    if (!b.layout || typeof b.layout !== "object" || !Number.isInteger(b.version)) throw new Error("Nothing to save.");
    if (JSON.stringify(b.layout).length > 100_000) throw new Error("That layout is too large.");
    return NextResponse.json({ version: await saveStaffLayout(me, idOf(request), { layout: b.layout, locked: b.locked, version: b.version as number }) });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(request: Request) {
  try {
    const b = (await request.json().catch(() => ({}))) as { action?: string; actionToken?: string };
    const me = await requireParticipantManager(request, b.actionToken);
    if (b.action !== "reset") throw new Error("Unknown action.");
    return NextResponse.json(await resetStaffLayout(me, idOf(request)));
  } catch (e) {
    return fail(e);
  }
}
