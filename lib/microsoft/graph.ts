import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { decrypt, encrypt } from "@/lib/credentials/crypto";
import { getProviderConfig } from "@/lib/credentials/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

// Microsoft Graph with DELEGATED access: each staff member signs in with their own
// Microsoft 365 account once (auth code + PKCE), and every Graph call runs as them, so the
// dashboard only ever sees what Microsoft 365 already lets that person see.
// App registration + consent: Credentials → Microsoft (lib/credentials/catalog.ts).

export const GRAPH = "https://graph.microsoft.com/v1.0";
export const CLOUD_SCOPES = "openid profile email offline_access User.Read Files.ReadWrite.All Sites.ReadWrite.All";
const ENC = { provider: "microsoft_user", field: "refresh_token" };

export class GraphError extends Error {
  constructor(message: string, public status: number, public code?: string) {
    super(message);
    this.name = "GraphError";
  }
}

export type MicrosoftConfig = { tenantId: string; clientId: string; clientSecret: string; siteUrl: string; clientsLibrary: string };

/** The app registration, or the list of missing settings. */
export async function microsoftConfig(): Promise<{ config: MicrosoftConfig | null; missing: string[] }> {
  const c = await getProviderConfig("microsoft");
  const missing = [
    !c.tenant_id && "Directory (tenant) ID",
    !c.client_id && "Application (client) ID",
    !c.client_secret && "Client secret Value",
  ].filter(Boolean) as string[];
  if (missing.length) return { config: null, missing };
  return {
    config: {
      tenantId: c.tenant_id!,
      clientId: c.client_id!,
      clientSecret: c.client_secret!,
      siteUrl: (c.site_url ?? "").trim().replace(/\/+$/, ""),
      clientsLibrary: (c.clients_library ?? "").trim() || "Clients",
    },
    missing: [],
  };
}

const tokenUrl = (tenant: string) => `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`;

// ── Sign-in (authorization code + PKCE) ─────────────────────────────────────
export function newPkce() {
  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge, state: randomBytes(18).toString("base64url") };
}

export function authorizeUrl(cfg: MicrosoftConfig, redirectUri: string, state: string, challenge: string, loginHint?: string) {
  const u = new URL(`https://login.microsoftonline.com/${encodeURIComponent(cfg.tenantId)}/oauth2/v2.0/authorize`);
  u.searchParams.set("client_id", cfg.clientId);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("redirect_uri", redirectUri);
  u.searchParams.set("response_mode", "query");
  u.searchParams.set("scope", CLOUD_SCOPES);
  u.searchParams.set("state", state);
  u.searchParams.set("code_challenge", challenge);
  u.searchParams.set("code_challenge_method", "S256");
  if (loginHint) u.searchParams.set("login_hint", loginHint);
  return u.toString();
}

type TokenResponse = { access_token: string; refresh_token?: string; expires_in: number; scope?: string };

async function tokenRequest(cfg: MicrosoftConfig, body: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(tokenUrl(cfg.tenantId), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: cfg.clientId, client_secret: cfg.clientSecret, scope: CLOUD_SCOPES, ...body }),
    cache: "no-store",
  });
  const json = (await res.json().catch(() => ({}))) as TokenResponse & { error?: string; error_description?: string };
  if (!res.ok || !json.access_token) {
    const reason = json.error_description?.split("\r\n")[0] || json.error || `HTTP ${res.status}`;
    throw new GraphError(`Microsoft sign-in failed: ${reason}`, res.status, json.error);
  }
  return json;
}

// Access tokens live only in this process's memory (about an hour); refresh tokens are
// stored encrypted. A restart just means one silent refresh per person.
const accessCache = new Map<string, { token: string; expires: number }>();

async function saveConnection(profileId: string, tokens: TokenResponse, me?: { id: string; mail?: string | null; userPrincipalName?: string; displayName?: string }) {
  if (!tokens.refresh_token) return;
  const enc = encrypt(tokens.refresh_token, ENC.provider, profileId, ENC.field);
  const db = createSupabaseAdminClient();
  const row: Record<string, unknown> = {
    profile_id: profileId,
    refresh_ciphertext: enc.ciphertext,
    refresh_iv: enc.iv,
    refresh_auth_tag: enc.auth_tag,
    refresh_key_version: enc.key_version,
    scopes: tokens.scope ?? null,
    updated_at: new Date().toISOString(),
  };
  if (me) {
    row.ms_user_id = me.id;
    row.email = me.mail || me.userPrincipalName || null;
    row.display_name = me.displayName ?? null;
    row.connected_at = new Date().toISOString();
    const { error } = await db.from("microsoft_connections").upsert(row, { onConflict: "profile_id" });
    if (error) throw error;
  } else {
    const { error } = await db.from("microsoft_connections").update(row).eq("profile_id", profileId);
    if (error) throw error;
  }
}

/** Finish sign-in: swap the code for tokens, read who signed in, store the connection. */
export async function completeSignIn(profileId: string, code: string, verifier: string, redirectUri: string) {
  const { config, missing } = await microsoftConfig();
  if (!config) throw new GraphError(`Microsoft 365 isn't set up: ${missing.join(", ")}.`, 400);
  const tokens = await tokenRequest(config, { grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: redirectUri });
  const meRes = await fetch(`${GRAPH}/me?$select=id,mail,userPrincipalName,displayName`, { headers: { authorization: `Bearer ${tokens.access_token}` }, cache: "no-store" });
  const me = await meRes.json();
  if (!meRes.ok) throw new GraphError("Signed in, but Microsoft wouldn't say who you are.", meRes.status);
  await saveConnection(profileId, tokens, me);
  accessCache.set(profileId, { token: tokens.access_token, expires: Date.now() + (tokens.expires_in - 120) * 1000 });
  return { email: me.mail || me.userPrincipalName, name: me.displayName as string };
}

export type ConnectionStatus = {
  configured: boolean;
  missing: string[];
  connected: boolean;
  email: string | null;
  name: string | null;
  siteUrl: string | null;
  clientsLibrary: string;
};

export async function connectionStatus(profileId: string): Promise<ConnectionStatus> {
  const { config, missing } = await microsoftConfig();
  const { data } = await createSupabaseAdminClient()
    .from("microsoft_connections")
    .select("email, display_name")
    .eq("profile_id", profileId)
    .maybeSingle();
  return {
    configured: Boolean(config),
    missing,
    connected: Boolean(data),
    email: data?.email ?? null,
    name: data?.display_name ?? null,
    siteUrl: config?.siteUrl || null,
    clientsLibrary: config?.clientsLibrary ?? "Clients",
  };
}

export async function disconnect(profileId: string) {
  accessCache.delete(profileId);
  await createSupabaseAdminClient().from("microsoft_connections").delete().eq("profile_id", profileId);
}

export class NotConnectedError extends GraphError {
  constructor() {
    super("Connect your Microsoft 365 account first (Cloud → Connect Microsoft 365).", 409, "not_connected");
  }
}

async function accessToken(profileId: string, force = false): Promise<string> {
  const hit = accessCache.get(profileId);
  if (!force && hit && hit.expires > Date.now()) return hit.token;
  const { config, missing } = await microsoftConfig();
  if (!config) throw new GraphError(`Microsoft 365 isn't set up: ${missing.join(", ")}.`, 400, "not_configured");
  const { data } = await createSupabaseAdminClient()
    .from("microsoft_connections")
    .select("refresh_ciphertext, refresh_iv, refresh_auth_tag, refresh_key_version")
    .eq("profile_id", profileId)
    .maybeSingle();
  if (!data) throw new NotConnectedError();
  const refresh = decrypt({
    ciphertext: data.refresh_ciphertext,
    iv: data.refresh_iv,
    auth_tag: data.refresh_auth_tag,
    key_version: data.refresh_key_version,
    provider: ENC.provider,
    instance: profileId,
    field: ENC.field,
  });
  try {
    const tokens = await tokenRequest(config, { grant_type: "refresh_token", refresh_token: refresh });
    // Microsoft rotates refresh tokens; keep the newest.
    if (tokens.refresh_token && tokens.refresh_token !== refresh) await saveConnection(profileId, tokens);
    accessCache.set(profileId, { token: tokens.access_token, expires: Date.now() + (tokens.expires_in - 120) * 1000 });
    return tokens.access_token;
  } catch (e) {
    // Revoked, expired or password changed: the person has to sign in again.
    if (e instanceof GraphError && (e.code === "invalid_grant" || e.code === "interaction_required")) {
      await disconnect(profileId);
      throw new NotConnectedError();
    }
    throw e;
  }
}

/** A Graph call as this staff member. `path` is relative to v1.0 (or a full URL, e.g. a nextLink). */
export async function graph<T = unknown>(profileId: string, path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const url = path.startsWith("https://") ? path : `${GRAPH}${path}`;
  const { json, ...rest } = init;
  const call = async (token: string) =>
    fetch(url, {
      ...rest,
      headers: { authorization: `Bearer ${token}`, ...(json !== undefined ? { "content-type": "application/json" } : {}), ...(rest.headers ?? {}) },
      body: json !== undefined ? JSON.stringify(json) : rest.body,
      cache: "no-store",
    });
  let res = await call(await accessToken(profileId));
  if (res.status === 401) res = await call(await accessToken(profileId, true));
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = (body as { error?: { code?: string; message?: string } }).error;
    const message =
      res.status === 403 || err?.code === "accessDenied"
        ? "Microsoft 365 says you don't have access to that."
        : res.status === 404 || err?.code === "itemNotFound"
          ? "That file or folder no longer exists."
          : err?.message || `Microsoft Graph error (HTTP ${res.status}).`;
    throw new GraphError(message, res.status, err?.code);
  }
  return body as T;
}
