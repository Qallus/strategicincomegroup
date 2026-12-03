import { after, NextResponse } from "next/server";
import { requestIp } from "@/lib/client/access";
import { notReady } from "@/lib/client/documents";
import { MAX_FILE } from "@/lib/client/files";
import { ClientApiError, clientError, requireClient } from "@/lib/client/guard";
import { pagesOff } from "@/lib/client/layouts";
import { clientSend, clientThread, readByClient } from "@/lib/client/messages";
import { readNotices } from "@/lib/client/notices";

export const runtime = "nodejs";
const soon = (e: unknown) => clientError(notReady(e) ? new ClientApiError("Messages aren't ready yet. Please call us.", 503) : e);

async function client() {
  const me = await requireClient();
  if ((await pagesOff()).includes("messages")) throw new ClientApiError("Not available.", 403);
  return me;
}

export async function GET(request: Request) {
  try {
    const me = await client();
    return NextResponse.json((await clientThread(me.contactId, new URL(request.url).searchParams.get("before"))) ?? { messages: [], more: false }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return soon(e);
  }
}

export async function POST(request: Request) {
  try {
    const me = await client();
    if (!request.headers.get("content-type")?.startsWith("multipart/form-data")) {
      const b = (await request.json().catch(() => ({}))) as { action?: unknown; id?: unknown };
      if (b.action !== "read") throw new ClientApiError("Unknown action.", 400);
      await Promise.all([readByClient(me, String(b.id ?? "")), readNotices(me, "message")]);
      return NextResponse.json({ ok: true });
    }
    if (Number(request.headers.get("content-length") ?? 0) > MAX_FILE + 1_000_000) throw new ClientApiError("That file is over 25 MB.", 413);
    const form = await request.formData().catch(() => null);
    if (!form) throw new ClientApiError("Please write a message.", 400);
    const f = form.get("file");
    if (f instanceof File && f.size > MAX_FILE) throw new ClientApiError("That file is over 25 MB.", 413);
    const alert = await clientSend(me, String(form.get("body") ?? ""), f instanceof File ? { bytes: new Uint8Array(await f.arrayBuffer()), name: f.name } : null, requestIp(request));
    if (alert) after(() => alert().catch((e) => console.error("[client messages] alert", e instanceof Error ? e.message : e)));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return soon(e);
  }
}
