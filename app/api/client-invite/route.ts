import { NextResponse } from "next/server";
import { InviteError, acceptInvite } from "@/lib/client/invites";
import { requestIp } from "@/lib/client/access";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

// A client turns their invitation into a login. The one-time link is the proof of who they are.
export async function POST(request: Request) {
  const b = (await request.json().catch(() => ({}))) as { token?: unknown; password?: unknown };
  try {
    const password = typeof b.password === "string" ? b.password : "";
    const email = await acceptInvite(typeof b.token === "string" ? b.token : "", password, requestIp(request));
    const supabase = await createClient();
    const signedIn = await supabase?.auth.signInWithPassword({ email, password }).catch(() => null);
    const ready = Boolean(signedIn && !signedIn.error);
    return NextResponse.json({ next: ready ? "/two-factor?next=/client" : "/login?next=/client" }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof InviteError) return NextResponse.json({ error: e.message }, { status: 400 });
    console.error("[client invite]", e);
    return NextResponse.json({ error: "We couldn't create your login. Please try again or call (480) 466-7070." }, { status: 500 });
  }
}
