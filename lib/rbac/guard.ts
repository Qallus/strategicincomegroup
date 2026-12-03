import { redirect } from "next/navigation";
import { getCurrentProfile, isPreviewing } from "@/lib/auth/server";
import { can, type Permission } from "@/lib/rbac/permissions";
import { isStaffRole } from "@/lib/rbac/roles";

/**
 * Server-side page/layout guard. Redirects to login if signed out, or to
 * /access-restricted if the current role lacks `permission`. Use at the top of a
 * dashboard page or (preferably) a folder layout so every nested route is covered.
 * Returns the profile for convenience.
 */
export async function requirePagePermission(permission: Permission, path = "/dashboard") {
  const profile = await getCurrentProfile();
  if (!profile) redirect(`/login?next=${encodeURIComponent(path)}`);
  if (profile.status !== "active" || !can(profile.role, permission)) redirect(isPreviewing(profile) ? "/dashboard" : "/access-restricted");
  return profile;
}

/** Staff-only guard for internal modules with no finer permission: an active account with a SIG team role. */
export async function requireStaffPage(path = "/dashboard") {
  const profile = await getCurrentProfile();
  if (!profile) redirect(`/login?next=${encodeURIComponent(path)}`);
  if (profile.status !== "active" || !isStaffRole(profile.role)) redirect(isPreviewing(profile) ? "/dashboard" : "/access-restricted");
  return profile;
}
