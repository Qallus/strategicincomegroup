import { OWNER_EMAILS } from "@/lib/auth/owners";
import { ROLES } from "@/lib/rbac/roles";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/** Active role for a verified login, or null. Mirrors getCurrentProfile (lib/auth/server.ts). */
export async function dashboardAccess(userId: string, email: string | null): Promise<{ id: string; role: string } | null> {
  const db = createSupabaseAdminClient();
  const mail = (email ?? "").trim().toLowerCase();
  const byId = await db.from("profiles").select("id,email,role,status").or(`id.eq.${userId},auth_user_id.eq.${userId}`).maybeSingle();
  if (byId.error) throw byId.error;
  let profile = byId.data;
  if (!profile && mail) {
    const byEmail = await db.from("profiles").select("id,email,role,status").eq("email", mail).maybeSingle();
    if (byEmail.error) throw byEmail.error;
    profile = byEmail.data;
  }
  if (OWNER_EMAILS.has(mail) || OWNER_EMAILS.has((profile?.email ?? "").trim().toLowerCase())) return { id: profile?.id ?? userId, role: ROLES.SUPER_ADMIN };
  return profile?.status === "active" ? { id: profile.id, role: profile.role } : null;
}
