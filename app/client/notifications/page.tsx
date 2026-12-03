import { ClientNotices } from "@/components/client/notices";
import { requireClientPage } from "@/lib/client/guard";
import { clientNotices } from "@/lib/client/notices";

export default async function ClientNotificationsPage() {
  const me = await requireClientPage("/client/notifications");
  return <ClientNotices notices={(await clientNotices(me.contactId)) ?? []} />;
}
