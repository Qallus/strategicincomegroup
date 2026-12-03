import { after, NextResponse } from "next/server";
import { requestIp } from "@/lib/client/access";
import { joinEvent, leaveEvent } from "@/lib/client/events";
import { ClientApiError, clientError, requireClient } from "@/lib/client/guard";
import { pagesOff } from "@/lib/client/layouts";

// The signed-in client's own event sign-ups.
export async function POST(request: Request) {
  try {
    const me = await requireClient();
    if ((await pagesOff()).includes("events")) throw new ClientApiError("Not available.", 403);
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const ip = requestIp(request);
    let waitlisted = false;
    let later: () => Promise<unknown>;
    if (b.action === "join") ({ waitlisted, later } = await joinEvent(me, b, ip));
    else if (b.action === "leave") later = await leaveEvent(me, b, ip);
    else throw new ClientApiError("Unknown action.", 400);
    after(() => later().catch((e) => console.error("[client events] notify", e instanceof Error ? e.message : e)));
    return NextResponse.json({ ok: true, waitlisted });
  } catch (e) {
    return clientError(e);
  }
}
