import { after, NextRequest, NextResponse } from "next/server";
import { conversionChannel, sanitizeAttribution } from "@/lib/analytics/attribution";
import { createRegistration, loadEventBySlug } from "@/lib/booking/data";
import { eventCancelUrl, notifyEventRegistered } from "@/lib/booking/event-notify";
import { newToken } from "@/lib/booking/manage";

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

// PUBLIC: register for a published event.
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const slug = String(body?.slug || "");
    const name = String(body?.name || "").trim();
    if (!slug || !name) throw new Error("Your name is required.");

    const event = await loadEventBySlug(slug, { publicOnly: true });
    if (!event) return NextResponse.json({ message: "Event not found." }, { status: 404 });

    if (event.audience === "invite_only") return NextResponse.json({ message: "This event is by invitation. Please call us to join." }, { status: 403 });
    const email = body?.email ? String(body.email).trim().slice(0, 200) : null;
    if (email && !EMAIL_RE.test(email)) throw new Error("Please enter a valid email address.");
    const cancel = email ? newToken() : null;

    // Website first/last touch; `source` records the credited channel (was always "public").
    const attribution = sanitizeAttribution(body?.attribution);

    const { registration, waitlisted } = await createRegistration({
      event_id: event.id,
      name,
      email,
      phone: body?.phone ? String(body.phone) : null,
      party_size: Number(body?.party_size) || 1,
      answers: body?.answers && typeof body.answers === "object" ? body.answers : {},
      source: conversionChannel(attribution),
      attribution,
      cancel_token_hash: cancel?.hash ?? null,
    });

    // After the response, so a slow or failed email can never fail the sign-up.
    const stored = cancel && registration.cancel_token_hash === cancel.hash ? cancel.token : null;
    after(() => notifyEventRegistered({ event, registration, cancelUrl: stored ? eventCancelUrl(stored) : null }));

    return NextResponse.json({
      ok: true,
      waitlisted,
      message: waitlisted
        ? "This event is full. You're on the waitlist and we'll be in touch if a spot opens."
        : email ? "You're registered! A confirmation is on its way." : "You're registered! We look forward to seeing you.",
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Registration failed";
    const status = /closed|not open|not found/i.test(msg) ? 409 : 400;
    return NextResponse.json({ message: msg }, { status });
  }
}
