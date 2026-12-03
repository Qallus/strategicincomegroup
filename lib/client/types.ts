export type TeamRole = "planner" | "csa";
export type TeamChoice = { employeeId: string; name: string; source: "staff" | "redtail" } | null;

export type PortalClient = {
  id: string;
  contactId: string;
  name: string;
  email: string | null;
  status: "invited" | "active" | "paused";
  isTest: boolean;
  invite: "sent" | "expired" | "failed" | "revoked" | null;
  inviteSentAt: string | null;
  termsAcceptedAt: string | null;
  lastSeenAt: string | null;
  planner: TeamChoice;
  csa: TeamChoice;
  household: { id: string; name: string; members: { contactId: string; name: string; relationship: string | null }[] } | null;
  createdAt: string;
};

export type PortalEmployee = { id: string; name: string; title: string | null; hasLogin: boolean };
export type PortalData = {
  clients: PortalClient[];
  employees: PortalEmployee[];
  aliases: { name: string; employeeId: string | null }[];
  settings: { enabled: boolean; termsBody: string; termsVersion: number };
  canInvite: boolean;
  canConfigure: boolean;
};
export type AuditRow = { id: number; action: string; actor: string; details: Record<string, unknown>; at: string };
