import { after, NextResponse } from "next/server";
import { loadEventBySlug } from "@/lib/booking/data";
import { cancelRegistration, notifyEventCancelled, registrationByToken } from "@/lib/booking/event-notify";

// PUBLIC (needs the link from the confirmation email). POST only, so an email scanner can't cancel by opening it.
export async function POST(request: Request) {
  const b = (await request.json().catch(() => ({}))) as { token?: unknown };
  const found = typeof b.token === "string" ? await registrationByToken(b.token) : null;
  if (!found) return NextResponse.json({ message: "This link isn't valid. Please call us." }, { status: 404 });
  try {
    const registration = await cancelRegistration(found.event, found.registration);
    after(async () => notifyEventCancelled({ event: (await loadEventBySlug(found.event.slug).catch(() => null)) ?? found.event, registration }));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ message: e instanceof Error ? e.message : "That didn't work." }, { status: 422 });
  }
}
