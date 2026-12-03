import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { teamsFor } from "./admin";
import type { ClientIdentity } from "./access";

/** Everything here is looked up from the signed-in client's own identity, never from an id in the request. */
export async function clientHome(me: ClientIdentity) {
  const db = createSupabaseAdminClient();
  const [contact, teams] = await Promise.all([
    db.from("contacts").select("first_name").eq("id", me.contactId).maybeSingle(),
    teamsFor([me.contactId]),
  ]);
  if (contact.error) throw contact.error;
  const t = teams.get(me.contactId);
  const picks = [{ role: "planner" as const, id: t?.planner?.employeeId }, { role: "csa" as const, id: t?.csa?.employeeId }].filter((p) => p.id);
  const { data: people, error } = picks.length
    ? await db.from("employee_profiles").select("id,full_name,job_title,photo_url,booking_href").in("id", picks.map((p) => p.id!))
    : { data: [], error: null };
  if (error) throw error;
  const team = picks.flatMap((p) => {
    const e = (people ?? []).find((x) => x.id === p.id);
    return e ? [{ role: p.role, name: e.full_name as string, title: e.job_title as string | null, photo: e.photo_url as string | null, bookingHref: e.booking_href as string | null }] : [];
  });
  return { firstName: (contact.data?.first_name as string | null) ?? "", team };
}
