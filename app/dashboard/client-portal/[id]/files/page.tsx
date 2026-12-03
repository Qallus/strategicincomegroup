import { notFound } from "next/navigation";
import { SectionHeader } from "@/components/dashboard/section-header";
import { ClientFiles } from "@/components/client/client-files";
import { loadAccount, needVisible } from "@/lib/client/admin";
import { clientName } from "@/lib/client/data";
import { photoVersions } from "@/lib/client/photos";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { requirePagePermission } from "@/lib/rbac/guard";

export default async function ClientFilesPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const { id } = await params;
  const me = await requirePagePermission(PERMISSIONS.MANAGE_PARTICIPANTS, "/dashboard/client-portal");
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const account = await loadAccount(id).catch(() => null);
  if (!account || !(await needVisible(me, account.contact_id).then(() => true, () => false))) notFound();
  const tab = (await searchParams).tab;
  const [name, photos] = await Promise.all([clientName(account.contact_id), photoVersions([account.contact_id])]);
  return (
    <div className="space-y-6">
      <SectionHeader title={name || "Client"} description="Message this client, share files and ask for what you need." />
      <ClientFiles photo={photos?.get(account.contact_id) ?? null} accountId={id} contactId={account.contact_id} tab={tab === "messages" || tab === "tasks" || tab === "plan" ? tab : "documents"} />
    </div>
  );
}
