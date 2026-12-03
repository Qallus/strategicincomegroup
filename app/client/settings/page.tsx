import { ClientSettings } from "@/components/client/settings";
import { requireClientPage } from "@/lib/client/guard";
import { emailAlertsOn } from "@/lib/client/notices";

export default async function ClientSettingsPage() {
  const me = await requireClientPage("/client/settings");
  return <ClientSettings emailOn={await emailAlertsOn(me.contactId)} />;
}
