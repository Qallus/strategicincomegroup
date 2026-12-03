import { NextResponse } from "next/server";
import { logClientEvent, requestIp } from "@/lib/client/access";
import { ClientApiError, clientError, requireClient } from "@/lib/client/guard";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export async function POST(request: Request) {
  try {
    const me = await requireClient({ beforeTerms: true });
    const body = (await request.json().catch(() => ({}))) as { version?: unknown };
    const db = createSupabaseAdminClient();
    const { data: s, error } = await db.from("client_portal_settings").select("terms_version").single();
    if (error) throw error;
    // They must have read the version that is current now.
    if (body.version !== s.terms_version) throw new ClientApiError("The terms were just updated. Refresh the page to read them.", 409);
    await logClientEvent({ contactId: me.contactId, actorId: me.profileId, actorType: "client", action: "terms_accepted", details: { version: s.terms_version }, ip: requestIp(request) });
    const r = await db.from("client_accounts").update({ terms_version: s.terms_version, terms_accepted_at: new Date().toISOString() }).eq("id", me.accountId);
    if (r.error) throw r.error;
    return NextResponse.json({ ok: true });
  } catch (e) {
    return clientError(e);
  }
}
