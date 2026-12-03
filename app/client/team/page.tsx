import { redirect } from "next/navigation";
import { ClientTeam } from "@/components/client/team";
import { clientTeam } from "@/lib/client/data";
import { requireClientPage } from "@/lib/client/guard";
import { pagesOff } from "@/lib/client/layouts";

export default async function ClientTeamPage() {
  const me = await requireClientPage("/client/team");
  if ((await pagesOff()).includes("team")) redirect("/client");
  return <ClientTeam team={await clientTeam(me.contactId)} />;
}
