import { cookies } from "next/headers";
import { VIEW_ROLE_COOKIE, viewedRole } from "@/lib/auth/view-role";
import { getVerifiedUser } from "@/lib/auth/claims";
import { createClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { ROLES, canAccessDashboard, normalizeAppRole, type AppRole } from "@/lib/rbac/roles";

import { OWNER_EMAILS } from "@/lib/auth/owners";

export type DashboardProfile = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: AppRole;
  status: "active" | "invited" | "pending" | "suspended" | "archived" | "inactive";
  avatarUrl: string | null;
  /** Their own role, when `role` may be one they are only viewing. */
  realRole?: AppRole;
};

export const isPreviewing = (p: DashboardProfile) => Boolean(p.realRole && p.realRole !== p.role);

/** Who is signed in, with the role being viewed ("View as", lib/auth/view-role.ts). Use this for pages. */
export async function getCurrentProfile(): Promise<DashboardProfile | null> {
  const real = await getRealProfile();
  return real && { ...real, role: viewedRole(real, (await cookies()).get(VIEW_ROLE_COOKIE)?.value), realRole: real.role };
}

/** Who is signed in, ignoring "View as". */
export async function getRealProfile(): Promise<DashboardProfile | null> {
  const supabase = await createClient();

  if (!supabase) {
    return {
      id: "local-preview",
      email: "planning@strategicincomegroup.com",
      firstName: "SIG",
      lastName: "Admin",
      role: ROLES.SUPER_ADMIN,
      status: "active",
      avatarUrl: null,
    };
  }

  // The cookie's signature is checked before anything in it is believed.
  const user = await getVerifiedUser();
  if (!user) return null;

  const admin = createSupabaseAdminClient();
  let { data: profile } = await admin
    .from("profiles")
    .select("id,auth_user_id,email,first_name,last_name,role,status,avatar_url")
    .or(`id.eq.${user.id},auth_user_id.eq.${user.id}`)
    .maybeSingle();

  if (!profile && user.email) {
    const byEmail = await admin
      .from("profiles")
      .select("id,auth_user_id,email,first_name,last_name,role,status,avatar_url")
      .eq("email", user.email.trim().toLowerCase())
      .maybeSingle();
    profile = byEmail.data;
  }

  if (profile && profile.auth_user_id !== user.id) {
    await admin.from("profiles").update({ auth_user_id: user.id, updated_at: new Date().toISOString() }).eq("id", profile.id);
  }

  const userEmail = (user.email ?? "").trim().toLowerCase();
  const profileEmail = (profile?.email ?? userEmail).trim().toLowerCase();
  const isOwner = OWNER_EMAILS.has(userEmail) || OWNER_EMAILS.has(profileEmail);
  // No profile, or a role we don't know, means no access. Never a default role.
  const knownRole = normalizeAppRole(profile?.role);
  const role = isOwner ? ROLES.SUPER_ADMIN : knownRole ?? ROLES.PARTICIPANT;
  const status = isOwner ? "active" : profile && knownRole ? profile.status : "inactive";

  return {
    id: profile?.id ?? user.id,
    email: profile?.email ?? user.email ?? "",
    firstName: profile?.first_name ?? "",
    lastName: profile?.last_name ?? "",
    role,
    status,
    avatarUrl: profile?.avatar_url ?? null,
  };
}

export function isActiveDashboardProfile(profile: DashboardProfile | null) {
  return Boolean(profile && profile.status === "active" && canAccessDashboard(profile.role));
}
