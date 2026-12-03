import { redirect } from "next/navigation";
import { ClientDocuments } from "@/components/client/documents";
import { clientDocs } from "@/lib/client/documents";
import { requireClientPage } from "@/lib/client/guard";
import { pagesOff } from "@/lib/client/layouts";

export default async function ClientDocumentsPage({ searchParams }: { searchParams: Promise<{ missing?: string }> }) {
  const me = await requireClientPage("/client/documents");
  if ((await pagesOff()).includes("documents")) redirect("/client");
  return <ClientDocuments docs={await clientDocs(me.contactId)} missing={(await searchParams).missing === "1"} />;
}
