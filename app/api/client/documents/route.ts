import { after, NextResponse } from "next/server";
import { requestIp } from "@/lib/client/access";
import { clientUpload, notReady, tellTeam } from "@/lib/client/documents";
import { MAX_FILE } from "@/lib/client/files";
import { ClientApiError, clientError, requireClient } from "@/lib/client/guard";
import { pagesOff } from "@/lib/client/layouts";

export const runtime = "nodejs";

// A client sends one file to SIG. It goes to their own vault and nowhere else.
export async function POST(request: Request) {
  try {
    const me = await requireClient();
    // Next cuts the body off at its own limit, so refuse early and say why.
    if (Number(request.headers.get("content-length") ?? 0) > MAX_FILE + 1_000_000) throw new ClientApiError("That file is over 25 MB.", 413);
    const form = await request.formData().catch(() => null);
    const file = form?.get("file");
    if (!form || !(file instanceof File)) throw new ClientApiError("Please choose a file.", 400);
    if (file.size > MAX_FILE) throw new ClientApiError("That file is over 25 MB.", 413);
    const taskId = String(form.get("taskId") ?? "") || null;
    // A to-do can ask for a file even when the Documents page is off.
    if ((await pagesOff()).includes(taskId ? "tasks" : "documents")) throw new ClientApiError("Not available.", 403);
    const d = await clientUpload(me, { bytes: new Uint8Array(await file.arrayBuffer()), name: file.name, category: String(form.get("category") ?? ""), taskId }, requestIp(request));
    after(() => tellTeam(me, "client_file", `sent “${d.title}”`));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return clientError(notReady(e) ? new ClientApiError("Uploads aren't ready yet. Please call us.", 503) : e);
  }
}
