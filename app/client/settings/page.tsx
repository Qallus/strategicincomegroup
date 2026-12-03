import { ClientSettings } from "@/components/client/settings";
import { requireClientPage } from "@/lib/client/guard";
import { alertSettings } from "@/lib/client/alerts";

export default async function ClientSettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const me = await requireClientPage("/client/settings");
  return <ClientSettings start={await alertSettings(me.contactId)} tab={(await searchParams).tab} />;
}
