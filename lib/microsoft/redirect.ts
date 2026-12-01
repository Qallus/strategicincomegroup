import "server-only";

/** This dashboard's public origin as the browser sees it (Coolify's proxy sets x-forwarded-*). */
export function requestOrigin(request: Request) {
  const url = new URL(request.url);
  const host = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() || request.headers.get("host") || url.host;
  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || url.protocol.replace(":", "");
  return `${proto}://${host}`;
}

/** Must match a Web redirect URI on the Entra app registration exactly. */
export const cloudRedirectUri = (request: Request) => `${requestOrigin(request)}/api/microsoft/callback`;

export const OAUTH_COOKIE = "sig_ms_oauth";

/** Only same-site dashboard paths may be returned to after sign-in. */
export const safeReturnTo = (v: string | null | undefined) => (v && /^\/dashboard(\/|$|\?)/.test(v) ? v : "/dashboard/cloud");
