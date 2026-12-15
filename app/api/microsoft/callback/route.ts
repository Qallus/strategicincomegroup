import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { requireParticipantManager } from "@/lib/user-management/auth";
import { completeSignIn } from "@/lib/microsoft/graph";
import { OAUTH_COOKIE, cloudRedirectUri, requestOrigin, safeReturnTo } from "@/lib/microsoft/redirect";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** GET /api/microsoft/callback — Microsoft sends the person back here after sign-in. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const jar = await cookies();
  const raw = jar.get(OAUTH_COOKIE)?.value;
  let saved: { state: string; verifier: string; returnTo: string; profileId: string } | null = null;
  try {
    saved = raw ? JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) : null;
  } catch {
    saved = null;
  }
  const returnTo = safeReturnTo(saved?.returnTo);
  const done = (params: Record<string, string>) => {
    const res = NextResponse.redirect(`${requestOrigin(request)}${returnTo}${returnTo.includes("?") ? "&" : "?"}${new URLSearchParams(params)}`);
    res.cookies.set(OAUTH_COOKIE, "", { path: "/api/microsoft", maxAge: 0 });
    return res;
  };

  const msError = url.searchParams.get("error_description") || url.searchParams.get("error");
  if (msError) return done({ ms_error: msError.split("\r\n")[0] });
  const code = url.searchParams.get("code");
  if (!saved || !code || url.searchParams.get("state") !== saved.state) {
    return done({ ms_error: "That sign-in link expired or didn't match. Try Connect Microsoft 365 again." });
  }

  try {
    // The sign-in belongs to whoever started it, and that must still be the signed-in person.
    const actor = await requireParticipantManager(request);
    if (actor.id !== saved.profileId) return done({ ms_error: "You signed in to the dashboard as someone else midway. Try again." });
    await completeSignIn(actor.id, code, saved.verifier, cloudRedirectUri(request));
    // Put their upcoming bookings on their Outlook calendar (in the background).
    void import("@/lib/microsoft/calendar")
      .then((m) => m.syncUpcomingForHost(actor.id))
      .catch((e) => console.error("[outlook] first sync failed", e instanceof Error ? e.message : e));
    return done({ ms_connected: "1" });
  } catch (e) {
    return done({ ms_error: e instanceof Error ? e.message : "Microsoft sign-in failed." });
  }
}
