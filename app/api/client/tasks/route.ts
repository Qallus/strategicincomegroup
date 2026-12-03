import { after, NextResponse } from "next/server";
import { requestIp } from "@/lib/client/access";
import { tellTeam } from "@/lib/client/documents";
import { ClientApiError, clientError, requireClient } from "@/lib/client/guard";
import { pagesOff } from "@/lib/client/layouts";
import { finishTask } from "@/lib/client/tasks";

export async function POST(request: Request) {
  try {
    const me = await requireClient();
    if ((await pagesOff()).includes("tasks")) throw new ClientApiError("Not available.", 403);
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    if (b.action !== "done") throw new ClientApiError("Unknown action.", 400);
    const title = await finishTask(me, String(b.id ?? ""), requestIp(request));
    after(() => tellTeam(me, "client_task", `finished “${title}”`));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return clientError(e);
  }
}
