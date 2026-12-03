import { NextResponse } from "next/server";
import { db, ok } from "@/lib/client/admin";
import { ClientApiError, clientError, requireClient } from "@/lib/client/guard";

// Turn alerts on or off for one of the client's devices.
// Only the browsers' own push services: our server sends to this address later.
const HOSTS = /^(fcm\.googleapis\.com|[a-z0-9-]+\.push\.apple\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com)$/;
const MAX_DEVICES = 10;

function endpointOf(raw: unknown) {
  try {
    const u = new URL(String(raw));
    if (u.protocol === "https:" && !u.port && !u.username && HOSTS.test(u.hostname) && u.href.length < 1000) return u.href;
  } catch {
    /* not a link */
  }
  throw new ClientApiError("This browser can't get alerts.", 400);
}

export async function POST(request: Request) {
  try {
    const me = await requireClient();
    const { subscription: s } = (await request.json().catch(() => ({}))) as { subscription?: { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } };
    const endpoint = endpointOf(s?.endpoint);
    const { p256dh, auth } = s?.keys ?? {};
    if (typeof p256dh !== "string" || typeof auth !== "string" || p256dh.length > 200 || auth.length > 100) throw new ClientApiError("This browser can't get alerts.", 400);
    const mine = ok(await db().from("push_subscriptions").select("endpoint").eq("user_id", me.profileId)) ?? [];
    if (mine.length >= MAX_DEVICES && !mine.some((m) => m.endpoint === endpoint)) throw new ClientApiError("Alerts are on for too many devices.", 400);
    ok(await db().from("push_subscriptions").upsert({ user_id: me.profileId, endpoint, p256dh, auth, user_agent: request.headers.get("user-agent")?.slice(0, 300) ?? null, last_used_at: new Date().toISOString() }, { onConflict: "endpoint" }));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return clientError(e);
  }
}

export async function DELETE(request: Request) {
  try {
    const me = await requireClient();
    const endpoint = endpointOf(new URL(request.url).searchParams.get("endpoint"));
    ok(await db().from("push_subscriptions").delete().eq("user_id", me.profileId).eq("endpoint", endpoint));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return clientError(e);
  }
}
