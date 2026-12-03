export const ROLES = {
  SUPER_ADMIN: "super_admin",
  ADMIN: "admin",
  TEAM_MEMBER: "team_member",
  FACILITATOR: "facilitator",
  CONTENT_REVIEWER: "content_reviewer",
  PASTOR_ELDER_REVIEWER: "pastor_elder_reviewer",
  PARTICIPANT: "participant",
  // A SIG client. Uses /client only, never /dashboard: keep it out of DASHBOARD_ROLES and STAFF_ROLES.
  // Created only by a client portal invitation (lib/client), never assigned by hand.
  CLIENT: "client",
} as const;

export type AppRole = (typeof ROLES)[keyof typeof ROLES];

export const ROLE_LABELS: Record<AppRole, string> = {
  [ROLES.SUPER_ADMIN]: "Super Admin",
  [ROLES.ADMIN]: "Admin",
  [ROLES.TEAM_MEMBER]: "Team Member",
  [ROLES.FACILITATOR]: "Facilitator",
  [ROLES.CONTENT_REVIEWER]: "Content Reviewer",
  [ROLES.PASTOR_ELDER_REVIEWER]: "Pastor/Elder Reviewer",
  [ROLES.PARTICIPANT]: "Participant",
  [ROLES.CLIENT]: "Client",
};

export const DASHBOARD_ROLES = [
  ROLES.SUPER_ADMIN,
  ROLES.ADMIN,
  ROLES.TEAM_MEMBER,
  ROLES.FACILITATOR,
  ROLES.CONTENT_REVIEWER,
  ROLES.PASTOR_ELDER_REVIEWER,
  ROLES.PARTICIPANT,
] as const satisfies readonly AppRole[];

/** Vetted SIG team roles. An allowlist: a role missing from here is never staff. */
export const STAFF_ROLES = [
  ROLES.SUPER_ADMIN,
  ROLES.ADMIN,
  ROLES.TEAM_MEMBER,
  ROLES.CONTENT_REVIEWER,
  ROLES.PASTOR_ELDER_REVIEWER,
] as const satisfies readonly AppRole[];

export function isStaffRole(role: string | null | undefined) {
  const r = normalizeAppRole(role);
  return Boolean(r && (STAFF_ROLES as readonly AppRole[]).includes(r));
}

export function isAppRole(role: string | null | undefined): role is AppRole {
  return Boolean(normalizeAppRole(role));
}

/** Roles a person can be given in Team & Users. Client logins come from a portal invitation instead. */
export function isAssignableRole(role: string | null | undefined): role is AppRole {
  const r = normalizeAppRole(role);
  return Boolean(r && r !== ROLES.CLIENT);
}

export function normalizeAppRole(role: string | null | undefined): AppRole | null {
  const normalized = role?.trim().toLowerCase();
  const matchedRole = Object.values(ROLES).find((value) => value === normalized);
  return matchedRole ?? null;
}

export function canAccessDashboard(role: string | null | undefined) {
  const normalizedRole = normalizeAppRole(role);
  return Boolean(normalizedRole && (DASHBOARD_ROLES as readonly AppRole[]).includes(normalizedRole));
}

// Portal = the member-facing area (facilitators + participants) plus everyone who can
// see the admin dashboard. Use this to gate shared content pages (Resources, Downloads,
// My Team, etc.) — NOT admin-only pages, which stay on canAccessDashboard.
export function canAccessPortal(role: string | null | undefined) {
  return canAccessDashboard(role) || normalizeAppRole(role) === ROLES.PARTICIPANT;
}
