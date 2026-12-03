import { ROLES, normalizeAppRole } from "@/lib/rbac/roles";
import { cookies } from "next/headers";
import { VIEW_ROLE_COOKIE, viewedRole } from "@/lib/auth/view-role";
import { verifyAdminActionToken } from "@/lib/auth/action-token";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

import { OWNER_EMAILS } from "@/lib/auth/owners";

export async function requireUserManager(request?: Request, actionToken?: string | null) {
  const { user } = await getAuthenticatedUser(request, actionToken);

  const { profile, error } = await getProfileForAuthUser(user);

  if (error) throw error;
  const role = await resolveRole(profile, user.email);
  if (!profile || profile.status !== "active") {
    throw new Error("Active admin profile required.");
  }
  if (role !== ROLES.SUPER_ADMIN && role !== ROLES.ADMIN) {
    throw new Error("User management permission required.");
  }

  return { ...profile, role };
}

export async function requireParticipantManager(request?: Request, actionToken?: string | null) {
  const { user } = await getAuthenticatedUser(request, actionToken);

  const { profile, error } = await getProfileForAuthUser(user);

  if (error) throw error;
  const role = await resolveRole(profile, user.email);
  if (!profile || profile.status !== "active") {
    throw new Error("Active dashboard profile required.");
  }
  if (!(role === ROLES.SUPER_ADMIN || role === ROLES.ADMIN || role === ROLES.TEAM_MEMBER)) {
    throw new Error("Participant management permission required.");
  }

  return { ...profile, role };
}

export async function requireContentManager(request?: Request, actionToken?: string | null) {
  const { user } = await getAuthenticatedUser(request, actionToken);

  const { profile, error } = await getProfileForAuthUser(user);

  if (error) throw error;
  const role = await resolveRole(profile, user.email);
  if (!profile || profile.status !== "active") {
    throw new Error("Active dashboard profile required.");
  }
  if (!(role === ROLES.SUPER_ADMIN || role === ROLES.ADMIN || role === ROLES.CONTENT_REVIEWER)) {
    throw new Error("Content management permission required.");
  }

  return { ...profile, role };
}

export async function requireAdminManager(request?: Request, actionToken?: string | null) {
  const { user } = await getAuthenticatedUser(request, actionToken);

  const { profile, error } = await getProfileForAuthUser(user);

  if (error) throw error;
  const role = await resolveRole(profile, user.email);
  if (!profile || profile.status !== "active") {
    throw new Error("Active admin profile required.");
  }
  if (!(role === ROLES.SUPER_ADMIN || role === ROLES.ADMIN)) {
    throw new Error("Admin permission required.");
  }

  return { ...profile, role };
}

// Build & send Experiences — admin-driven program builder. Super Admin / Admin only.
export async function requireExperienceManager(request?: Request, actionToken?: string | null) {
  const { user } = await getAuthenticatedUser(request, actionToken);

  const { profile, error } = await getProfileForAuthUser(user);

  if (error) throw error;
  const role = await resolveRole(profile, user.email);
  if (!profile || profile.status !== "active") {
    throw new Error("Active admin profile required.");
  }
  if (!(role === ROLES.SUPER_ADMIN || role === ROLES.ADMIN)) {
    throw new Error("Experience management permission required.");
  }

  return { ...profile, role };
}

// Facilitator surfaces (My Team, add/notify participant). Facilitators plus admins,
// who may also operate. Team operations are scoped to the actor's own teams downstream.
export async function requireFacilitator(request?: Request, actionToken?: string | null) {
  const { user } = await getAuthenticatedUser(request, actionToken);

  const { profile, error } = await getProfileForAuthUser(user);

  if (error) throw error;
  const role = await resolveRole(profile, user.email);
  if (!profile || profile.status !== "active") {
    throw new Error("Active profile required.");
  }
  if (!(role === ROLES.SUPER_ADMIN || role === ROLES.ADMIN || role === ROLES.FACILITATOR)) {
    throw new Error("Facilitator permission required.");
  }

  return { ...profile, role };
}

export async function requireSuperAdmin(request?: Request, actionToken?: string | null) {
  const { user } = await getAuthenticatedUser(request, actionToken);

  const { profile, error } = await getProfileForAuthUser(user);

  if (error) throw error;
  const role = await resolveRole(profile, user.email);
  if (!profile || profile.status !== "active") {
    throw new Error("Active admin profile required.");
  }
  if (role !== ROLES.SUPER_ADMIN) {
    throw new Error("Super Admin permission required.");
  }

  return { ...profile, role };
}

// Any active dashboard account. Client portal logins are refused: their routes are under
// /api/client and use requireClient (lib/client/guard.ts).
export async function requireActiveProfile(request?: Request, actionToken?: string | null) {
  const { user } = await getAuthenticatedUser(request, actionToken);
  const { profile, error } = await getProfileForAuthUser(user);
  if (error) throw error;
  const role = await resolveRole(profile, user.email);
  if (!profile || profile.status !== "active") {
    throw new Error("Active profile required.");
  }
  if (role === ROLES.CLIENT) throw new Error("Dashboard permission required.");
  return { ...profile, role };
}

async function getAuthenticatedUser(request?: Request, actionToken?: string | null) {
  const supabase = await createClient();

  if (!supabase) {
    throw new Error("Supabase Auth is not configured.");
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (user) return { user };

  const token = request?.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim();
  if (token) {
    const admin = createSupabaseAdminClient();
    const {
      data: { user: tokenUser },
    } = await admin.auth.getUser(token);
    if (tokenUser) return { user: tokenUser };
  }

  const requestActionToken = actionToken || request?.headers.get("x-sig-action-token") || null;
  const actionPayload = verifyAdminActionToken(requestActionToken);
  if (actionPayload) {
    return { user: { id: actionPayload.profileId, email: actionPayload.email } };
  }

  throw new Error("Authentication required.");
}

/** Their role, or the one a Super Admin is viewing as (lib/auth/view-role.ts). Calls with no cookie are unchanged. */
async function resolveRole(profile: { id: string; email?: string | null; role?: string | null } | null, authEmail?: string | null) {
  const role = normalizeResolvedRole(profile, authEmail);
  if (!profile || role !== ROLES.SUPER_ADMIN) return role;
  let cookie: string | undefined;
  try {
    cookie = (await cookies()).get(VIEW_ROLE_COOKIE)?.value;
  } catch {
    /* not inside a web request */
  }
  return viewedRole({ role, id: profile.id }, cookie);
}

function normalizeResolvedRole(profile: { email?: string | null; role?: string | null } | null, authEmail?: string | null) {
  const userEmail = (authEmail ?? "").trim().toLowerCase();
  const profileEmail = (profile?.email ?? "").trim().toLowerCase();
  if (OWNER_EMAILS.has(userEmail) || OWNER_EMAILS.has(profileEmail)) return ROLES.SUPER_ADMIN;
  const role = normalizeAppRole(profile?.role);
  if (!role) throw new Error("Active profile required.");
  return role;
}

async function getProfileForAuthUser(user: { id: string; email?: string | null }) {
  const admin = createSupabaseAdminClient();
  let { data: profile, error } = await admin
    .from("profiles")
    .select("id,auth_user_id,role,status,email")
    .or(`auth_user_id.eq.${user.id},id.eq.${user.id}`)
    .maybeSingle();

  if (!profile && !error && user.email) {
    const byEmail = await admin
      .from("profiles")
      .select("id,auth_user_id,role,status,email")
      .eq("email", user.email.trim().toLowerCase())
      .maybeSingle();
    profile = byEmail.data;
    error = byEmail.error;
  }

  if (profile && profile.auth_user_id !== user.id) {
    await admin.from("profiles").update({ auth_user_id: user.id, updated_at: new Date().toISOString() }).eq("id", profile.id);
  }

  return { profile, error };
}
