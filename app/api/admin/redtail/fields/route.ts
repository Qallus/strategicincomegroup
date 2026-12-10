import { NextResponse } from "next/server";
import { errorMessage } from "@/lib/errors";
import { redtailActivityShape, redtailActivityTypes } from "@/lib/redtail/shape";
import { requireSuperAdmin } from "@/lib/user-management/auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    await requireSuperAdmin(request);
  } catch (e) {
    const msg = errorMessage(e);
    return NextResponse.json({ error: msg }, { status: /authentication/i.test(msg) ? 401 : 403 });
  }
  try {
    const [replies, types] = await Promise.all([redtailActivityShape(), redtailActivityTypes().catch(() => null)]);
    return NextResponse.json({ activityTypes: types, replies }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    // Redtail's own error text can include record details, so it isn't passed on.
    console.error("[redtail fields]", e);
    return NextResponse.json({ error: /only runs|not set/.test(errorMessage(e)) ? errorMessage(e) : "Redtail didn't answer. Please try again." }, { status: 400 });
  }
}
