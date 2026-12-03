import "server-only";
import type { DashboardLayout } from "@/lib/dashboard/types";
import { logClientEvent } from "./access";
import { type Actor, db, loadAccount, needAdmin, needVisible, ok } from "./admin";
import { FALLBACK_LOCKED, cleanLayout, cleanLocked, fallbackLayout } from "./layout-rules";
import { CLIENT_PAGES } from "./widgets";

export type ResolvedLayout = { layout: DashboardLayout; locked: string[]; version: number; level: "client" | "staff" | "default" | "fallback" };
type Row = { layout: unknown; locked: string[]; version: number };
export class LayoutConflict extends Error {}

/** True while the layouts SQL file hasn't been run yet: the portal still works, on the built-in layout. */
const notReady = (e: { code?: string } | null) => Boolean(e?.code && ["42P01", "PGRST205", "42703", "PGRST204"].includes(e.code));

async function rows(accountId: string | null) {
  const [t, l] = await Promise.all([
    db().from("client_layout_templates").select("layout,locked,version").maybeSingle(),
    accountId ? db().from("client_layouts").select("source,layout,locked,version").eq("account_id", accountId) : { data: [], error: null },
  ]);
  for (const r of [t, l]) if (r.error && !notReady(r.error)) throw r.error;
  const own = (l.data ?? []) as (Row & { source: string })[];
  return { template: (t.data ?? null) as Row | null, staff: own.find((x) => x.source === "staff") ?? null, client: own.find((x) => x.source === "client") ?? null };
}

/** The first that exists: the client's own → staff's for them → SIG's default → built in. Locks come from SIG only. */
export async function resolveLayout(accountId: string | null, skipOwn = false): Promise<ResolvedLayout> {
  const r = await rows(accountId);
  const locked = cleanLocked((r.staff ?? r.template)?.locked ?? FALLBACK_LOCKED);
  const own = skipOwn ? null : r.client;
  const pick = own ?? r.staff ?? r.template;
  const level = own ? "client" : r.staff ? "staff" : r.template ? "default" : "fallback";
  return { layout: cleanLayout(pick?.layout ?? fallbackLayout(), locked), locked, version: pick?.version ?? 0, level };
}

/** Saves only over the version the editor loaded. 0 = nothing saved yet. Returns the new version. */
async function save(table: "client_layouts" | "client_layout_templates", match: Record<string, string | boolean>, values: Record<string, unknown>, version: number) {
  const next = version + 1;
  const row = { ...values, version: next, updated_at: new Date().toISOString() };
  if (version === 0) {
    const { error } = await db().from(table).insert({ ...match, ...row });
    if (error?.code === "23505") throw new LayoutConflict();
    if (error) throw error;
  } else {
    const done = ok(await db().from(table).update(row).match(match).eq("version", version).select("version"));
    if (!done?.length) throw new LayoutConflict();
  }
  return next;
}

// ── The client ───────────────────────────────────────────────────────────────
export async function clientLayout(accountId: string) {
  const r = await resolveLayout(accountId);
  // The version of THEIR row. On staff's or SIG's layout they have none yet.
  return { ...r, version: r.level === "client" ? r.version : 0 };
}
export async function saveClientLayout(me: { accountId: string; profileId: string }, layout: unknown, version: number) {
  const { locked } = await resolveLayout(me.accountId);
  return save("client_layouts", { account_id: me.accountId, source: "client" }, { layout: cleanLayout(layout, locked), updated_by: me.profileId }, version);
}
export async function resetClientLayout(accountId: string) {
  ok(await db().from("client_layouts").delete().eq("account_id", accountId).eq("source", "client"));
  return clientLayout(accountId);
}

// ── Staff. accountId null = SIG's default ────────────────────────────────────
async function allowed(actor: Actor, accountId: string | null) {
  if (!accountId) {
    needAdmin(actor);
    return null;
  }
  const a = await loadAccount(accountId);
  await needVisible(actor, a.contact_id);
  return a;
}
export async function staffLayout(actor: Actor, accountId: string | null) {
  await allowed(actor, accountId);
  const [r, raw] = await Promise.all([resolveLayout(accountId, true), rows(accountId)]);
  return { ...r, version: (accountId ? raw.staff : raw.template)?.version ?? 0, clientHasOwn: Boolean(raw.client) };
}
export async function saveStaffLayout(actor: Actor, accountId: string | null, body: { layout: unknown; locked: unknown; version: number }) {
  const a = await allowed(actor, accountId);
  const locked = cleanLocked(body.locked);
  const values = { layout: cleanLayout(body.layout, locked), locked, updated_by: actor.id };
  const version = accountId
    ? await save("client_layouts", { account_id: accountId, source: "staff" }, values, body.version)
    : await save("client_layout_templates", { id: true }, values, body.version);
  // Autosave runs often, so only the first save and lock changes are worth a history entry.
  if (body.version === 0) await logClientEvent({ contactId: a?.contact_id ?? null, actorId: actor.id, actorType: "staff", action: a ? "layout_made" : "default_layout_made" });
  return version;
}
export async function resetStaffLayout(actor: Actor, accountId: string | null) {
  const a = await allowed(actor, accountId);
  await logClientEvent({ contactId: a?.contact_id ?? null, actorId: actor.id, actorType: "staff", action: a ? "layout_reset" : "default_layout_reset" });
  if (accountId) ok(await db().from("client_layouts").delete().eq("account_id", accountId).eq("source", "staff"));
  else ok(await db().from("client_layout_templates").delete().eq("id", true));
  return staffLayout(actor, accountId);
}
/** Drops the client's own changes, so the layout staff made is what they see. */
export async function clearClientOwn(actor: Actor, accountId: string) {
  const a = await allowed(actor, accountId);
  await logClientEvent({ contactId: a!.contact_id, actorId: actor.id, actorType: "staff", action: "layout_client_cleared" });
  ok(await db().from("client_layouts").delete().eq("account_id", accountId).eq("source", "client"));
}

// ── Pages on and off ─────────────────────────────────────────────────────────
export async function pagesOff(): Promise<string[]> {
  const { data, error } = await db().from("client_portal_settings").select("pages_off").maybeSingle();
  if (error && !notReady(error)) throw error;
  return (data?.pages_off as string[] | undefined) ?? [];
}
export async function setPage(actor: Actor, page: string, on: boolean) {
  needAdmin(actor);
  if (!CLIENT_PAGES.some((p) => p.id === page)) throw new Error("Unknown page.");
  const off = new Set(await pagesOff());
  if (on) off.delete(page);
  else off.add(page);
  ok(await db().from("client_portal_settings").update({ pages_off: [...off], updated_by: actor.id, updated_at: new Date().toISOString() }).eq("id", true));
  await logClientEvent({ contactId: null, actorId: actor.id, actorType: "staff", action: "portal_page_changed", details: { page, on } });
}
