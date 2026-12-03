import { redirect } from "next/navigation";
import { ClientPlanView } from "@/components/client/plan";
import { requireClientPage } from "@/lib/client/guard";
import { pagesOff } from "@/lib/client/layouts";
import { clientPlanPage } from "@/lib/client/plan";

export default async function ClientPlanPage() {
  const me = await requireClientPage("/client/plan");
  if ((await pagesOff()).includes("plan")) redirect("/client");
  return <ClientPlanView plan={await clientPlanPage(me.contactId)} />;
}
