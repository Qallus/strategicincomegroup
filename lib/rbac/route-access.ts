import { PERMISSIONS, can, type Permission } from "@/lib/rbac/permissions";
import { canAccessDashboard, isStaffRole } from "@/lib/rbac/roles";

// What each dashboard section needs. Checked in middleware, BEFORE the page runs.
// A layout's redirect is not enough: Next renders a page alongside its layout and sends
// what it rendered in the redirect response. Keep this in step with the layouts.
// Longest match wins. "staff" = any vetted SIG team role.
const RULES: [string, Permission | "staff"][] = [
  ["/dashboard/ai-agent", PERMISSIONS.MANAGE_SETTINGS],
  ["/dashboard/analytics", PERMISSIONS.VIEW_REPORTS],
  ["/dashboard/birthdays", PERMISSIONS.MANAGE_PARTICIPANTS],
  ["/dashboard/blog-posts", PERMISSIONS.REVIEW_CONTENT],
  ["/dashboard/bookings", "staff"],
  ["/dashboard/business-cards", PERMISSIONS.MANAGE_SETTINGS],
  ["/dashboard/careers", PERMISSIONS.REVIEW_CONTENT],
  ["/dashboard/client-portal", PERMISSIONS.MANAGE_PARTICIPANTS],
  ["/dashboard/cloud", "staff"],
  ["/dashboard/cms", PERMISSIONS.MANAGE_CMS],
  ["/dashboard/contacts", PERMISSIONS.MANAGE_PARTICIPANTS],
  ["/dashboard/credentials", PERMISSIONS.MANAGE_CREDENTIALS],
  ["/dashboard/dialer", PERMISSIONS.MANAGE_SETTINGS],
  ["/dashboard/email-inbox", PERMISSIONS.MANAGE_SETTINGS],
  ["/dashboard/email-templates", PERMISSIONS.MANAGE_SETTINGS],
  ["/dashboard/emails", PERMISSIONS.MANAGE_SETTINGS],
  ["/dashboard/form-submissions", "staff"],
  ["/dashboard/media-studio", PERMISSIONS.MANAGE_SETTINGS],
  ["/dashboard/outlook", "staff"],
  ["/dashboard/plans", "staff"],
  ["/dashboard/project-manager", "staff"],
  ["/dashboard/reports", PERMISSIONS.VIEW_REPORTS],
  ["/dashboard/settings", PERMISSIONS.MANAGE_SETTINGS],
  ["/dashboard/site-notices", PERMISSIONS.MANAGE_SETTINGS],
  ["/dashboard/sms", PERMISSIONS.MANAGE_SETTINGS],
  ["/dashboard/social-media", PERMISSIONS.MANAGE_SETTINGS],
  ["/dashboard/tags-segments", PERMISSIONS.MANAGE_PARTICIPANTS],
  ["/dashboard/user-management", PERMISSIONS.MANAGE_USERS],
  ["/dashboard/workspace", PERMISSIONS.MANAGE_WORKSPACE],
];

export function canOpenDashboardPath(role: string | null | undefined, path: string): boolean {
  if (!canAccessDashboard(role)) return false;
  const rule = RULES.filter(([p]) => path === p || path.startsWith(`${p}/`)).sort((a, b) => b[0].length - a[0].length)[0];
  if (!rule) return true;
  return rule[1] === "staff" ? isStaffRole(role) : can(role, rule[1]);
}
