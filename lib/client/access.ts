import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { ROLES } from "@/lib/rbac/roles";

// The one rule for who may use the client portal. Used by middleware (before a page runs),
// every /client page and every /api/client route. Not "server-only" because middleware
// imports it, but it needs the service role key, so it can only run on the server.

export const IDLE_MINUTES = 30;

export type ClientIdentity = { profileId: string; accountId: string; contactId: string; isTest: boolean; termsCurrent: boolean; sessionId: string };
export type ClientAccess =
  | { ok: true; client: ClientIdentity }
  | { ok: false; reason: "not_client" | "paused" | "closed" | "two_step" | "idle" };

export async function checkClientAccess(user: { id: string; aal: string | null; sessionId: string | null }): Promise<ClientAccess> {
  const db = createSupabaseAdminClient();
  // By verified login id only. Never by email: spouses can share one.
  const { data: profile, error } = await db.from("profiles").select("id,role,status").eq("id", user.id).maybeSingle();
  if (error) throw error;
  if (!profile || profile.role !== ROLES.CLIENT) return { ok: false, reason: "not_client" };

  const [acc, set] = await Promise.all([
    db.from("client_accounts").select("id,contact_id,status,is_test,terms_version,terms_accepted_at,last_seen_at").eq("profile_id", profile.id).maybeSingle(),
    db.from("client_portal_settings").select("enabled,terms_version").maybeSingle(),
  ]);
  if (acc.error) throw acc.error;
  if (set.error) throw set.error;
  const account = acc.data;
  if (!account) return { ok: false, reason: "not_client" };
  if (profile.status !== "active" || account.status !== "active") return { ok: false, reason: "paused" };
  if (!set.data?.enabled && !account.is_test) return { ok: false, reason: "closed" };
  if (user.aal !== "aal2" || !user.sessionId) return { ok: false, reason: "two_step" };

  const now = Date.now();
  const ses = await db.from("client_sessions").select("profile_id,last_seen_at").eq("session_id", user.sessionId).maybeSingle();
  if (ses.error) throw ses.error;
  const seen = ses.data ? new Date(ses.data.last_seen_at as string).getTime() : null;
  if (ses.data && ses.data.profile_id !== profile.id) return { ok: false, reason: "not_client" };
  if (seen !== null && now - seen > IDLE_MINUTES * 60_000) return { ok: false, reason: "idle" };
  if (seen === null) {
    const { error: e } = await db.from("client_sessions").upsert({ session_id: user.sessionId, profile_id: profile.id }, { onConflict: "session_id", ignoreDuplicates: true });
    if (e) throw e;
    await logClientEvent({ contactId: account.contact_id, actorId: profile.id, actorType: "client", action: "signed_in" });
    await db.from("client_accounts").update({ last_seen_at: new Date().toISOString() }).eq("id", account.id);
  } else if (now - seen > 60_000) {
    const at = new Date().toISOString();
    await Promise.all([
      db.from("client_sessions").update({ last_seen_at: at }).eq("session_id", user.sessionId),
      db.from("client_accounts").update({ last_seen_at: at }).eq("id", account.id),
    ]);
  }

  return {
    ok: true,
    client: {
      profileId: profile.id,
      accountId: account.id,
      contactId: account.contact_id,
      isTest: account.is_test,
      termsCurrent: Boolean(account.terms_accepted_at) && account.terms_version === set.data?.terms_version,
      sessionId: user.sessionId,
    },
  };
}

/** Where to send someone who can't open a /client page. */
export function deniedPath(reason: Extract<ClientAccess, { ok: false }>["reason"], path: string) {
  if (reason === "two_step") return `/two-factor?next=${encodeURIComponent(path)}`;
  if (reason === "idle") return "/auth/idle";
  return "/access-restricted";
}

export async function logClientEvent(e: {
  contactId: string | null; actorId: string | null; actorType: "client" | "staff" | "system"; action: string; details?: Record<string, unknown>; ip?: string | null;
}) {
  const { error } = await createSupabaseAdminClient().from("client_audit_log").insert({
    contact_id: e.contactId, actor_id: e.actorId, actor_type: e.actorType, action: e.action, details: e.details ?? {}, ip: e.ip ?? null,
  });
  if (error) throw error;
}

export const requestIp = (request: Request) => request.headers.get("x-forwarded-for")?.split(",")[0].trim().slice(0, 64) || null;
