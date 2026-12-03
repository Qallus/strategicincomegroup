import { NextResponse } from "next/server";
import { requestIp } from "@/lib/client/access";
import { openClientDoc } from "@/lib/client/documents";
import { ClientApiError, requireClient } from "@/lib/client/guard";
import { pagesOff } from "@/lib/client/layouts";

export const runtime = "nodejs";
const headers = { "cache-control": "no-store", "referrer-policy": "no-referrer" };

// Open or download one file. Opens in a tab, so problems send the client back to a page, not to raw text.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireClient();
    // Files also open from a message, so either page being on is enough.
    const off = await pagesOff();
    if (off.includes("documents") && off.includes("messages")) throw new ClientApiError("Not available.", 403);
    const url = await openClientDoc(me, (await params).id, new URL(request.url).searchParams.get("download") === "1", requestIp(request));
    return NextResponse.redirect(url, { status: 302, headers });
  } catch (e) {
    const status = e instanceof ClientApiError ? e.status : 500;
    if (status === 500) console.error("[client documents]", e);
    if (request.headers.get("sec-fetch-mode") !== "navigate") return NextResponse.json({ error: e instanceof ClientApiError ? e.message : "Something went wrong." }, { status, headers });
    return new NextResponse(null, { status: 302, headers: { ...headers, location: status === 401 ? "/login?next=/client/documents" : "/client/documents?missing=1" } });
  }
}
