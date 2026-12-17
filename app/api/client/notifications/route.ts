import { NextResponse } from "next/server";
import { requestIp } from "@/lib/client/access";
import { setChoice, setTexts } from "@/lib/client/alerts";
import { notReady } from "@/lib/client/documents";
import { ClientApiError, clientError, requireClient } from "@/lib/client/guard";
import { pagesOff } from "@/lib/client/layouts";
import { unreadForClient } from "@/lib/client/messages";
import { bellState, readNotices, setEmailAlerts } from "@/lib/client/notices";

// The bell count, "mark all read" and the email choice.
export async function GET() {
  try {
    const me = await requireClient();
    const off = await pagesOff();
    const [bell, messages] = await Promise.all([bellState(me.contactId), off.includes("messages") ? 0 : unreadForClient(me.contactId, me.profileId)]);
    return NextResponse.json({ ...bell, pending: off.includes("appointments") ? 0 : bell.pending, messages }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return clientError(e);
  }
}

export async function POST(request: Request) {
  try {
    const me = await requireClient();
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    if (b.action === "read") await readNotices(me);
    else if (b.action === "email") await setEmailAlerts(me, b.on === true);
    else if (b.action === "choice") await setChoice(me, b.channel, b.topic, b.on === true);
    else if (b.action === "texts") await setTexts(me, b.on === true, b.agree === true, requestIp(request), request.headers.get("user-agent"));
    else throw new ClientApiError("Unknown action.", 400);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return clientError(notReady(e) ? new ClientApiError("This isn't ready yet.", 503) : e);
  }
}
