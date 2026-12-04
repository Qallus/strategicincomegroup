import { ROLES, type AppRole } from "@/lib/rbac/roles";

// "View as": a Super Admin looks at the dashboard as another role. The cookie only counts for
// the Super Admin who set it, so it can lower access but never raise it. No server-only imports:
// middleware uses this too.

export const VIEW_ROLE_COOKIE = "sig-view-role";
export const PREVIEW_REFUSAL = "Preview mode: saving is off. Switch back to Super Admin first.";
export const VIEW_ROLE_SECONDS = 8 * 60 * 60;
/** Dashboards to preview. Client has its own sample portal at /client-preview. */
export const VIEW_ROLES: readonly AppRole[] = [ROLES.ADMIN, ROLES.TEAM_MEMBER, ROLES.CONTENT_REVIEWER];
export const viewRoleValue = (role: AppRole, profileId: string) => `${role}.${profileId}`;

/** The role to show: the chosen one for a real Super Admin, otherwise their own. */
export function viewedRole(real: { role: AppRole; id: string }, cookie: string | undefined): AppRole {
  if (real.role !== ROLES.SUPER_ADMIN || !cookie) return real.role;
  return VIEW_ROLES.find((r) => cookie === viewRoleValue(r, real.id)) ?? real.role;
}

/** Looking only: what a preview may still send. Sign in and out, switching back, card data (it only reads) and visit counts. */
export const previewMaySend = (path: string) => /^\/(auth\/|api\/auth\/|api\/t(\/|$)|api\/dashboard\/data$|api\/client-preview\/data$)/.test(path);
