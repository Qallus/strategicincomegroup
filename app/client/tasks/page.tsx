import { redirect } from "next/navigation";
import { ClientTasks } from "@/components/client/tasks";
import { requireClientPage } from "@/lib/client/guard";
import { pagesOff } from "@/lib/client/layouts";
import { clientTasks } from "@/lib/client/tasks";

export default async function ClientTasksPage() {
  const me = await requireClientPage("/client/tasks");
  if ((await pagesOff()).includes("tasks")) redirect("/client");
  return <ClientTasks tasks={await clientTasks(me.contactId)} />;
}
