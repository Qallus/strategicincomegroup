import { after, NextResponse } from "next/server";
import { SlotTakenError } from "@/lib/booking/manage";
import { requestIp } from "@/lib/client/access";
import { ClientApiError, clientError, requireClient } from "@/lib/client/guard";
import { pagesOff } from "@/lib/client/layouts";
import { bookMeeting, cancelMeeting, moveMeeting, moveSlots, newSlots } from "@/lib/client/meetings";

// The signed-in client's own meetings. Whose meetings comes from the login only.
async function start() {
  const me = await requireClient();
  if ((await pagesOff()).includes("appointments")) throw new ClientApiError("Not available.", 403);
  return me;
}

export async function GET(request: Request) {
  try {
    const me = await start();
    const q = new URL(request.url).searchParams;
    const slots = q.get("id") ? await moveSlots(me.contactId, q.get("id")!) : await newSlots(me.contactId, q.get("type") ?? "");
    return NextResponse.json({ slots }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return clientError(e);
  }
}

export async function POST(request: Request) {
  try {
    const me = await start();
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const ip = requestIp(request);
    const later =
      b.action === "book" ? await bookMeeting(me, b, { ip, userAgent: request.headers.get("user-agent") })
      : b.action === "move" ? await moveMeeting(me, b, ip)
      : b.action === "cancel" ? await cancelMeeting(me, b, ip)
      : null;
    if (!later) throw new ClientApiError("Unknown action.", 400);
    after(() => later().catch((e) => console.error("[client meetings] notify", e instanceof Error ? e.message : e)));
    return NextResponse.json({ ok: true, ...("status" in later ? { status: later.status } : {}) });
  } catch (e) {
    if (e instanceof SlotTakenError) return NextResponse.json({ error: "That time isn't open any more. Please pick another.", taken: true }, { status: 409 });
    return clientError(e);
  }
}
