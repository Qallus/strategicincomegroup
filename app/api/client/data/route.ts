import { NextResponse } from "next/server";
import { runClientRequests } from "@/lib/client/cards";
import { clientError, requireClient } from "@/lib/client/guard";
import type { WidgetDataRequest } from "@/lib/dashboard/types";

// Data for the client's Overview cards. Whose data comes from the login only.
export async function POST(request: Request) {
  try {
    const me = await requireClient();
    const b = (await request.json().catch(() => ({}))) as { requests?: unknown };
    const requests = Array.isArray(b.requests) ? (b.requests as WidgetDataRequest[]) : [];
    return NextResponse.json({ results: await runClientRequests(me, requests) }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return clientError(e);
  }
}
