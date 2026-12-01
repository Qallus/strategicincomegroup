import "server-only";

import { redtailConfig, redtailGet } from "@/lib/redtail/client";
import { mapContact } from "@/lib/redtail/map";
import type { RedtailEnvironment } from "@/lib/redtail/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

// Redtail → SIG contact sync, v1: one-way pull (BUILD_PLAN Phase 3). Redtail is the system
// of record for client master data, so Redtail wins on the fields mapped below; SIG-only
// fields (tags, notes, list, opt-ins, owner, conversion) are never overwritten.
//
//   full         GET /contacts?page=N                       every contact, page by page
//   incremental  GET /contacts/search?updated_since=…&page=N  only what changed since the last good run
//
// Both send Redtail's `include` header so addresses, phones, emails and family come back
// embedded (one request per 200 contacts instead of four per contact).
//
// Deliberately NOT copied: tax_id (SSN/EIN) — SIG doesn't need it, so it stays only in Redtail.
// Date of birth, gender, marital status and date of death are copied for client automations.

const INCLUDE = "addresses,phones,emails,family,family.members";
const PAGE_SIZE = 200;
const MAX_PAGES = 500; // 100,000 contacts — a runaway guard, not a real limit for SIG
const OVERLAP_MS = 10 * 60_000; // re-read the 10 minutes before the last run, so nothing slips between runs
const STALE_RUN_MS = 30 * 60_000;

type Json = Record<string, unknown>;
export type SyncMode = "full" | "incremental";

export type SyncResult = {
  ok: boolean;
  runId?: string;
  environment?: RedtailEnvironment;
  mode?: SyncMode;
  since?: string | null;
  counts?: Counts;
  error?: string;
};

type Counts = { fetched: number; created: number; updated: number; linked: number; unchanged: number; archived: number };

const list = (v: unknown) => (Array.isArray(v) ? (v as Json[]) : []);

type Existing = { id: string; status: string; email: string | null; custom_fields: Json | null; redtail_id: number | null; redtail_hash: string | null };

export async function runRedtailContactSync(opts: { mode?: SyncMode; triggeredBy?: string | null } = {}): Promise<SyncResult> {
  const sb = createSupabaseAdminClient();
  const cfg = await redtailConfig();
  const env = cfg.environment;
  if (!cfg.userKey) return { ok: false, environment: env, error: `Redtail ${env} isn't connected yet (Credentials → CRM → Test connection).` };

  // One run per environment at a time; a run stuck longer than 30 minutes is marked failed.
  const { data: running } = await sb.from("redtail_sync_runs").select("id, started_at").eq("environment", env).eq("status", "running");
  for (const r of running ?? []) {
    if (Date.now() - new Date(r.started_at).getTime() < STALE_RUN_MS) return { ok: false, environment: env, error: "A Redtail sync is already running." };
    await sb.from("redtail_sync_runs").update({ status: "error", finished_at: new Date().toISOString(), error: "Timed out (no finish recorded)." }).eq("id", r.id);
  }

  // Incremental needs a previous good run; otherwise this is the first (full) sync.
  let mode: SyncMode = opts.mode ?? "incremental";
  let since: string | null = null;
  if (mode === "incremental") {
    const { data: last } = await sb
      .from("redtail_sync_runs")
      .select("started_at")
      .eq("environment", env)
      .eq("status", "success")
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (last) since = new Date(new Date(last.started_at).getTime() - OVERLAP_MS).toISOString();
    else mode = "full";
  }

  const { data: run, error: runErr } = await sb
    .from("redtail_sync_runs")
    .insert({ environment: env, mode, since, triggered_by: opts.triggeredBy ?? null })
    .select("id")
    .single();
  if (runErr || !run) return { ok: false, environment: env, error: runErr?.message ?? "Couldn't start the sync run." };

  const counts: Counts = { fetched: 0, created: 0, updated: 0, linked: 0, unchanged: 0, archived: 0 };
  try {
    for (let page = 1; page <= MAX_PAGES; page++) {
      const path = mode === "full" ? "/contacts" : "/contacts/search";
      const params: Record<string, string | number> = mode === "full" ? { page } : { page, updated_since: since! };
      const payload = await redtailGet<{ contacts?: Json[]; meta?: { total_pages?: number } }>(path, params, cfg, "userkey", {
        include: INCLUDE,
        pagesize: String(PAGE_SIZE),
      });
      const contacts = list(payload?.contacts);
      counts.fetched += contacts.length;
      if (contacts.length) await applyPage(sb, env, contacts, counts);
      const totalPages = Number(payload?.meta?.total_pages ?? 0);
      if (!contacts.length || (totalPages && page >= totalPages) || (!totalPages && contacts.length < PAGE_SIZE)) break;
    }
    await sb.from("redtail_sync_runs").update({ status: "success", finished_at: new Date().toISOString(), ...counts }).eq("id", run.id);
    return { ok: true, runId: run.id, environment: env, mode, since, counts };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Redtail sync failed.";
    await sb.from("redtail_sync_runs").update({ status: "error", finished_at: new Date().toISOString(), error: message.slice(0, 1000), ...counts }).eq("id", run.id);
    return { ok: false, runId: run.id, environment: env, mode, since, counts, error: message };
  }
}

async function applyPage(sb: ReturnType<typeof createSupabaseAdminClient>, env: RedtailEnvironment, contacts: Json[], counts: Counts) {
  const mapped = contacts.filter((c) => c.id != null).map((c) => ({ id: Number(c.id), ...mapContact(c) }));
  const cols = "id, status, email, custom_fields, redtail_id, redtail_hash";

  // Already linked to these Redtail ids…
  const { data: linkedRows, error: e1 } = await sb.from("contacts").select(cols).eq("redtail_environment", env).in("redtail_id", mapped.map((m) => m.id));
  if (e1) throw e1;
  const byRedtail = new Map((linkedRows as Existing[]).map((r) => [Number(r.redtail_id), r]));

  // …or an unlinked SIG contact with the same email (link it rather than duplicate it).
  const emails = [...new Set(mapped.filter((m) => !byRedtail.has(m.id) && m.fields.email).map((m) => m.fields.email!))];
  const byEmail = new Map<string, Existing[]>();
  if (emails.length) {
    const { data: emailRows, error: e2 } = await sb.from("contacts").select(cols).is("redtail_id", null).in("email", emails);
    if (e2) throw e2;
    for (const r of emailRows as Existing[]) {
      const k = (r.email ?? "").toLowerCase();
      byEmail.set(k, [...(byEmail.get(k) ?? []), r]);
    }
  }

  const now = new Date().toISOString();
  const inserts: Record<string, unknown>[] = [];
  for (const m of mapped) {
    const sync = { redtail_id: m.id, redtail_environment: env, redtail_updated_at: m.updatedAt, redtail_synced_at: now, redtail_hash: m.hash };
    let existing = byRedtail.get(m.id);
    let linking = false;
    if (!existing && m.fields.email) {
      const candidates = byEmail.get(m.fields.email) ?? [];
      if (candidates.length === 1) {
        existing = candidates[0];
        byEmail.delete(m.fields.email); // one Redtail contact per SIG contact
        linking = true;
      }
    }

    if (!existing) {
      if (m.status === "archived") continue; // deleted in Redtail and never seen in SIG
      inserts.push({
        ...m.fields,
        ...sync,
        type: "contact",
        status: m.status,
        source: "Redtail",
        custom_fields: { redtail: m.redtail },
        // SIG's clients have all agreed to texts (A2P 10DLC-registered number), so SMS starts on.
        // Email marketing consent isn't recorded in Redtail; staff opt people in explicitly.
        email_opt_in: false,
        sms_opt_in: true,
      });
      continue;
    }

    if (!linking && existing.redtail_hash === m.hash) {
      counts.unchanged++;
      continue;
    }
    // A contact SIG has converted keeps its SIG status unless Redtail deleted it.
    const status = existing.status === "converted" && m.status !== "archived" ? "converted" : m.status;
    const { error } = await sb
      .from("contacts")
      .update({ ...m.fields, ...sync, status, custom_fields: { ...(existing.custom_fields ?? {}), redtail: m.redtail } })
      .eq("id", existing.id);
    if (error) throw error;
    if (linking) counts.linked++;
    else if (m.status === "archived" && existing.status !== "archived") counts.archived++;
    else counts.updated++;
  }

  if (inserts.length) {
    const { error } = await sb.from("contacts").insert(inserts);
    if (error) throw error;
    counts.created += inserts.length;
  }
}

/** Recent runs and how many contacts are linked, for the dashboard panel. */
export async function redtailSyncStatus() {
  const sb = createSupabaseAdminClient();
  let environment: RedtailEnvironment = "development";
  let connected = false;
  try {
    const cfg = await redtailConfig();
    environment = cfg.environment;
    connected = Boolean(cfg.userKey);
  } catch {
    connected = false;
  }
  const [{ data: runs }, { count }] = await Promise.all([
    sb.from("redtail_sync_runs").select("id, mode, status, started_at, finished_at, fetched, created, updated, linked, unchanged, archived, error").eq("environment", environment).order("started_at", { ascending: false }).limit(5),
    sb.from("contacts").select("id", { count: "exact", head: true }).eq("redtail_environment", environment).not("redtail_id", "is", null),
  ]);
  return { connected, environment, linkedContacts: count ?? 0, runs: runs ?? [] };
}
