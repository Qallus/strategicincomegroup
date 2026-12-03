import { redirect } from "next/navigation";
import { Appointments } from "@/components/client/appointments";
import { requireClientPage } from "@/lib/client/guard";
import { pagesOff } from "@/lib/client/layouts";
import { bookableMeetings, clientContact, clientMeetings } from "@/lib/client/meetings";

export default async function ClientAppointmentsPage({ searchParams }: { searchParams: Promise<{ book?: string }> }) {
  const me = await requireClientPage("/client/appointments");
  if ((await pagesOff()).includes("appointments")) redirect("/book");
  const [meetings, options, contact, q] = await Promise.all([clientMeetings(me.contactId), bookableMeetings(me.contactId), clientContact(me.contactId), searchParams]);
  return <Appointments key={q.book ?? "list"} meetings={meetings} options={options} email={contact.email} phone={contact.phone} startBooking={q.book === "1"} />;
}
