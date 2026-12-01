import { getProviderConfig } from "@/lib/credentials/server";
import { REDTAIL_ENV_LABEL, resolveRedtail, type RedtailEnvironment } from "@/lib/redtail/env";

// Redtail CRM API client (scaffolding for the Phase 3 sync — see BUILD_PLAN.md).
//
// Auth (Redtail public API v1):
//   - UserKey auth (preferred):  Authorization: Userkeyauth base64(API_KEY:USER_KEY)
//   - Basic auth (bootstrap):    Authorization: Basic base64(API_KEY:USERNAME:PASSWORD)
//     GET /authentication with Basic auth returns the user key to store in REDTAIL_USER_KEY.
// Confirm endpoint shapes against SIG's Redtail API documentation before relying on fields.

export type RedtailConfig = {
  environment: RedtailEnvironment;
  baseUrl: string;
  apiKey: string;
  userKey?: string;
  username?: string;
  password?: string;
};

// Read from SIG Credentials (Dashboard → Credentials → CRM), falling back to the REDTAIL_* env
// vars. Uses the ACTIVE environment's base URL, API Key and UserKey (see lib/redtail/env.ts).
export async function redtailConfig(): Promise<RedtailConfig> {
  const r = resolveRedtail(await getProviderConfig("redtail"));
  if (!r.apiKey) {
    throw new Error(`Redtail ${REDTAIL_ENV_LABEL[r.environment]} API Key is not set (Dashboard → Credentials → CRM).`);
  }
  return { environment: r.environment, baseUrl: r.baseUrl, apiKey: r.apiKey, userKey: r.userKey, username: r.username, password: r.password };
}

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");

export function authHeader(cfg: RedtailConfig, mode: "userkey" | "basic" = cfg.userKey ? "userkey" : "basic") {
  if (mode === "userkey") {
    if (!cfg.userKey) throw new Error(`Redtail ${REDTAIL_ENV_LABEL[cfg.environment]} UserKey is not set (Credentials → CRM → Test connection fetches it).`);
    return `Userkeyauth ${b64(`${cfg.apiKey}:${cfg.userKey}`)}`;
  }
  if (!cfg.username || !cfg.password) throw new Error("Redtail UserKey is not set and no username/password is available for basic auth.");
  return `Basic ${b64(`${cfg.apiKey}:${cfg.username}:${cfg.password}`)}`;
}

/** GET a Redtail endpoint with retry on 429/5xx (respecting Retry-After). Read-only by design for now. */
export async function redtailGet<T = unknown>(
  path: string,
  params: Record<string, string | number> = {},
  cfgIn?: RedtailConfig,
  mode?: "userkey" | "basic",
  /** Extra request headers, e.g. Redtail's `include` (embed addresses/phones/emails) and `pagesize` (default 50). */
  headers: Record<string, string> = {},
): Promise<T> {
  const cfg = cfgIn ?? (await redtailConfig());
  const url = new URL(`${cfg.baseUrl}${path.startsWith("/") ? path : `/${path}`}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(url, { headers: { ...headers, Authorization: authHeader(cfg, mode), Accept: "application/json" } });
    if (res.status === 429 || res.status >= 500) {
      const wait = Number(res.headers.get("retry-after")) * 1000 || 500 * 2 ** attempt;
      await new Promise((r) => setTimeout(r, wait));
      continue;
    }
    if (!res.ok) throw new Error(`Redtail ${res.status} ${res.statusText} on ${url.pathname}: ${(await res.text()).slice(0, 300)}`);
    return (await res.json()) as T;
  }
  throw new Error(`Redtail request kept failing: ${url.pathname}`);
}
