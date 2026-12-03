import { redirect } from "next/navigation";
import { ClientResources } from "@/components/client/resources";
import { clientArticles } from "@/lib/client/cards";
import { requireClientPage } from "@/lib/client/guard";
import { pagesOff } from "@/lib/client/layouts";

export default async function ClientResourcesPage() {
  await requireClientPage("/client/resources");
  if ((await pagesOff()).includes("resources")) redirect("/client");
  return <ClientResources articles={await clientArticles(12)} />;
}
