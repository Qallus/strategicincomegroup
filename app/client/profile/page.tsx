import { ClientProfileView } from "@/components/client/profile";
import { requireClientPage } from "@/lib/client/guard";
import { clientProfile } from "@/lib/client/plan";

export default async function ClientProfilePage() {
  const me = await requireClientPage("/client/profile");
  return <ClientProfileView profile={await clientProfile(me.contactId)} />;
}
