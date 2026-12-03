import { SectionHeader } from "@/components/dashboard/section-header";
import { ClientPortalManager } from "@/components/client/portal-manager";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { requirePagePermission } from "@/lib/rbac/guard";

export default async function ClientPortalPage() {
  await requirePagePermission(PERMISSIONS.MANAGE_PARTICIPANTS, "/dashboard/client-portal");
  return (
    <div className="space-y-6">
      <SectionHeader title="Client Portal" description="Invite clients, set their team and link family members." />
      <ClientPortalManager />
    </div>
  );
}
