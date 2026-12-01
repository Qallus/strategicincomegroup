import { NextResponse } from "next/server";
import { requireParticipantManager } from "@/lib/user-management/auth";
import { redtailSyncStatus, runRedtailContactSync, type SyncMode } from "@/lib/redtail/sync";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Redtail → SIG contact sync (read-only against Redtail).
 *
 *   POST ?mode=incremental|full   run a sync. Coolify scheduled tasks call it with CRON_SECRET
 *                                 (scripts/redtail-sync-cron.mjs); staff who manage contacts
 *                                 can run it from Dashboard → Contacts ("Sync now").
 *   GET                           last runs + linked-contact count for the active environment.
 */
function cronAuthorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  const presented = request.headers.get("x-cron-secret") || request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() || "";
  return Boolean(secret && presented && presented === secret);
}

function authError(error: unknown) {
  const message = error instanceof Error ? error.message : "Not allowed.";
  return NextResponse.json({ error: message }, { status: /authentication|sign in/i.test(message) ? 401 : 403 });
}

export async function POST(request: Request) {
  let triggeredBy: string | null = null;
  if (!cronAuthorized(request)) {
    try {
      triggeredBy = (await requireParticipantManager(request)).id;
    } catch (error) {
      return authError(error);
    }
  }
  const raw = new URL(request.url).searchParams.get("mode");
  const mode: SyncMode = raw === "full" ? "full" : "incremental";
  try {
    const result = await runRedtailContactSync({ mode, triggeredBy });
    const busy = result.error === "A Redtail sync is already running.";
    return NextResponse.json(result, { status: result.ok ? 200 : busy ? 409 : 500 });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Redtail sync failed." }, { status: 500 });
  }
}

export async function GET(request: Request) {
  try {
    await requireParticipantManager(request);
  } catch (error) {
    return authError(error);
  }
  try {
    return NextResponse.json(await redtailSyncStatus());
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Couldn't load sync status." }, { status: 500 });
  }
}
