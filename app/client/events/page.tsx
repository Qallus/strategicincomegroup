import { redirect } from "next/navigation";
import { ClientEvents } from "@/components/client/events";
import { clientEventList } from "@/lib/client/events";
import { requireClientPage } from "@/lib/client/guard";
import { pagesOff } from "@/lib/client/layouts";

export default async function ClientEventsPage() {
  const me = await requireClientPage("/client/events");
  if ((await pagesOff()).includes("events")) redirect("/events");
  return <ClientEvents events={await clientEventList(me.contactId)} />;
}
