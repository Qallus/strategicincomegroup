import { NextResponse } from "next/server";
import { ClientApiError, clientError, requireClient } from "@/lib/client/guard";
import { LayoutConflict, resetClientLayout, saveClientLayout } from "@/lib/client/layouts";

// The signed-in client's own Overview layout.
export async function PUT(request: Request) {
  try {
    const me = await requireClient();
    const b = (await request.json().catch(() => ({}))) as { layout?: unknown; version?: unknown };
    if (!b.layout || typeof b.layout !== "object" || !Number.isInteger(b.version)) throw new ClientApiError("Nothing to save.", 400);
    if (JSON.stringify(b.layout).length > 100_000) throw new ClientApiError("That page is too large.", 413);
    return NextResponse.json({ version: await saveClientLayout(me, b.layout, b.version as number) });
  } catch (e) {
    if (e instanceof LayoutConflict) return NextResponse.json({ error: "Your page was changed in another window. Refresh to see it." }, { status: 409 });
    return clientError(e);
  }
}

export async function POST(request: Request) {
  try {
    const me = await requireClient();
    const b = (await request.json().catch(() => ({}))) as { action?: unknown };
    if (b.action !== "reset") throw new ClientApiError("Unknown action.", 400);
    return NextResponse.json(await resetClientLayout(me.accountId));
  } catch (e) {
    return clientError(e);
  }
}
