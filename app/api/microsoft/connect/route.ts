import { NextResponse } from "next/server";
import { requireParticipantManager } from "@/lib/user-management/auth";
import { authorizeUrl, microsoftConfig, newPkce } from "@/lib/microsoft/graph";
import { OAUTH_COOKIE, cloudRedirectUri, requestOrigin, safeReturnTo } from "@/lib/microsoft/redirect";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/microsoft/connect?returnTo=/dashboard/cloud
 * Starts the staff member's own Microsoft 365 sign-in (auth code + PKCE). The PKCE verifier and
 * state ride in a short-lived httpOnly cookie that only the callback reads.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const returnTo = safeReturnTo(url.searchParams.get("returnTo"));
  const back = (error: string) => NextResponse.redirect(`${requestOrigin(request)}${returnTo}${returnTo.includes("?") ? "&" : "?"}ms_error=${encodeURIComponent(error)}`);

  let actor;
  try {
    actor = await requireParticipantManager(request);
  } catch {
    return NextResponse.redirect(`${requestOrigin(request)}/login?next=${encodeURIComponent(returnTo)}`);
  }
  const { config, missing } = await microsoftConfig();
  if (!config) return back(`Microsoft 365 isn't set up yet (Credentials → Microsoft): ${missing.join(", ")}.`);

  const { verifier, challenge, state } = newPkce();
  const res = NextResponse.redirect(authorizeUrl(config, cloudRedirectUri(request), state, challenge, actor.email ?? undefined));
  res.cookies.set(OAUTH_COOKIE, Buffer.from(JSON.stringify({ state, verifier, returnTo, profileId: actor.id })).toString("base64url"), {
    httpOnly: true,
    secure: url.protocol === "https:" || request.headers.get("x-forwarded-proto") === "https",
    sameSite: "lax",
    path: "/api/microsoft",
    maxAge: 600,
  });
  return res;
}
