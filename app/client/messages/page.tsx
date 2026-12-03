import { redirect } from "next/navigation";
import { ClientMessages } from "@/components/client/messages";
import { requireClientPage } from "@/lib/client/guard";
import { pagesOff } from "@/lib/client/layouts";
import { clientThread } from "@/lib/client/messages";

export default async function ClientMessagesPage() {
  const me = await requireClientPage("/client/messages");
  if ((await pagesOff()).includes("messages")) redirect("/client");
  return <ClientMessages first={await clientThread(me.contactId)} />;
}
