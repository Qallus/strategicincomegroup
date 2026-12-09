import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { teamsFor } from "./admin";
import type { TeamCard } from "./types";

// contactId must come from the signed-in client's own identity, never from an id in the request.

export async function clientFirstName(contactId: string) {
  const { data, error } = await createSupabaseAdminClient().from("contacts").select("first_name").eq("id", contactId).maybeSingle();
  if (error) throw error;
  return (data?.first_name as string | null) ?? "";
}

export async function clientName(contactId: string) {
  const { data, error } = await createSupabaseAdminClient().from("contacts").select("first_name,last_name,email").eq("id", contactId).maybeSingle();
  if (error) throw error;
  return data ? [data.first_name, data.last_name].filter(Boolean).join(" ") || data.email || "" : "";
}

const firstParagraph = (text: string | null) => text?.split(/\n\s*\n/).map((p) => p.trim()).find(Boolean) ?? null;

export async function clientTeam(contactId: string): Promise<TeamCard[]> {
  const t = (await teamsFor([contactId])).get(contactId);
  const picks = [{ role: "planner" as const, id: t?.planner?.employeeId }, { role: "csa" as const, id: t?.csa?.employeeId }].filter((p) => p.id);
  if (!picks.length) return [];
  const { data, error } = await createSupabaseAdminClient().from("employee_profiles").select("id,full_name,job_title,photo_url,phone,email,booking_href,office,experience,hobbies,slug,is_published").in("id", picks.map((p) => p.id!));
  if (error) throw error;
  return picks.flatMap((p) => {
    const e = (data ?? []).find((x) => x.id === p.id);
    return e ? [{ role: p.role, name: e.full_name ?? "SIG team", title: e.job_title, photo: e.photo_url, phone: e.phone, email: e.email, bookingHref: e.booking_href,
      office: e.office, about: firstParagraph(e.experience), hobbies: e.hobbies, profileHref: e.is_published && e.slug ? `/team/${e.slug}` : null }] : [];
  });
}
