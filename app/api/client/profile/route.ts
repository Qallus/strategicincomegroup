import { after, NextResponse } from "next/server";
import { requestIp } from "@/lib/client/access";
import { notReady, tellTeam } from "@/lib/client/documents";
import { ClientApiError, clientError, requireClient } from "@/lib/client/guard";
import { askChange, cancelChange } from "@/lib/client/plan";

// Ask SIG to change contact details, or take the request back.
export async function POST(request: Request) {
  try {
    const me = await requireClient();
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    if (b.action === "ask") {
      await askChange(me, b.changes, typeof b.note === "string" ? b.note : "", requestIp(request));
      after(() => tellTeam(me, "client_change", "asked to change their details"));
    } else if (b.action === "cancel") await cancelChange(me, String(b.id ?? ""), requestIp(request));
    else throw new ClientApiError("Unknown action.", 400);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return clientError(notReady(e) ? new ClientApiError("This isn't ready yet. Please call us.", 503) : e);
  }
}
