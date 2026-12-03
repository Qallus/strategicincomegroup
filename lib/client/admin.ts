import "server-only";
import crypto from "crypto";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { ROLES } from "@/lib/rbac/roles";
import { logClientEvent } from "./access";
import { endFamilyShares } from "./documents";
import { waitingSince } from "./messages";
import { photoVersions } from "./photos";
import { openRequests } from "./plan";
import { pagesOff } from "./layouts";
import type { AuditRow, PortalClient, PortalData, TeamChoice, TeamRole } from "./types";

// Staff side of the client portal (Dashboard → Clients → Client Portal).
// Invitations are in ./invites.

export type Actor = { id: string; role: string };
export const isAdmin = (a: Actor) => a.role === ROLES.SUPER_ADMIN || a.role === ROLES.ADMIN;
export const fullName = (c: { first_name?: string | null; last_name?: string | null; email?: string | null }) =>
  [c.first_name, c.last_name].filter(Boolean).join(" ").trim() || c.email || "Unnamed";
const key = (name: string) => name.trim().toLowerCase().replace(/\s+/g, " ");
export const hash = (token: string) => crypto.createHash("sha256").update(token).digest("hex");
export const db = () => createSupabaseAdminClient();

export function ok<T>(r: { data: T; error: unknown }): T {
  if (r.error) throw r.error;
  return r.data;
}

// ── Who is on a client's team ────────────────────────────────────────────────
type RedtailNames = { writing_advisor?: string | null; servicing_advisor?: string | null };
/** Planner (CFP) and CSA: the staff choice if there is one, otherwise the matched Redtail name. */
export async function teamsFor(contactIds: string[]) {
  const out = new Map<string, { planner: TeamChoice; csa: TeamChoice }>();
  if (!contactIds.length) return out;
  const [rows, aliases, employees, contacts] = await Promise.all([
    db().from("client_team").select("contact_id,role,employee_profile_id").in("contact_id", contactIds).then(ok),
    db().from("advisor_aliases").select("name_key,employee_profile_id").then(ok),
    db().from("employee_profiles").select("id,full_name").then(ok),
    db().from("contacts").select("id,custom_fields").in("id", contactIds).then(ok),
  ]);
  const nameOf = new Map((employees ?? []).map((e) => [e.id as string, (e.full_name as string) ?? "Team member"]));
  const aliasOf = new Map((aliases ?? []).map((a) => [a.name_key as string, a.employee_profile_id as string]));
  for (const c of contacts ?? []) {
    const rt = ((c.custom_fields as { redtail?: RedtailNames } | null)?.redtail ?? {}) as RedtailNames;
    const pick = (role: TeamRole, redtail?: string | null): TeamChoice => {
      const chosen = (rows ?? []).find((r) => r.contact_id === c.id && r.role === role)?.employee_profile_id as string | undefined;
      if (chosen) return { employeeId: chosen, name: nameOf.get(chosen) ?? "Team member", source: "staff" };
      const matched = redtail ? aliasOf.get(key(redtail)) : undefined;
      return matched ? { employeeId: matched, name: nameOf.get(matched) ?? "Team member", source: "redtail" } : null;
    };
    out.set(c.id as string, { planner: pick("planner", rt.writing_advisor), csa: pick("csa", rt.servicing_advisor) });
  }
  return out;
}

/** Admins may work with any client; other staff only with clients whose team they are on. */
async function visibleContactIds(actor: Actor, contactIds: string[]): Promise<Set<string>> {
  if (isAdmin(actor)) return new Set(contactIds);
  const me = ok(await db().from("employee_profiles").select("id").eq("profile_id", actor.id).maybeSingle());
  if (!me) return new Set();
  const teams = await teamsFor(contactIds);
  return new Set(contactIds.filter((id) => teams.get(id)?.planner?.employeeId === me.id || teams.get(id)?.csa?.employeeId === me.id));
}

/** Admins, or staff on this client's team. */
export async function needVisible(actor: Actor, contactId: string) {
  if (!(await visibleContactIds(actor, [contactId])).has(contactId)) throw new Error("Client not found.");
}

export function needAdmin(actor: Actor) {
  if (!isAdmin(actor)) throw new Error("Only an Admin can do that.");
}

export async function loadAccount(id: string) {
  const a = ok(await db().from("client_accounts").select("id,contact_id,profile_id,status,is_test").eq("id", id).maybeSingle());
  if (!a) throw new Error("Client not found.");
  return a as { id: string; contact_id: string; profile_id: string | null; status: string; is_test: boolean };
}

// ── Lists ────────────────────────────────────────────────────────────────────
export async function portalData(actor: Actor): Promise<PortalData> {
  const accounts = ok(await db().from("client_accounts").select("*").order("created_at", { ascending: false })) ?? [];
  const seen = await visibleContactIds(actor, accounts.map((a) => a.contact_id as string));
  const mine = accounts.filter((a) => seen.has(a.contact_id));
  const ids = mine.map((a) => a.contact_id as string);

  const [contacts, invites, teams, members, employees, aliases, settings, off, waiting, asking, photos] = await Promise.all([
    ids.length ? db().from("contacts").select("id,first_name,last_name,email").in("id", ids).then(ok) : [],
    mine.length ? db().from("client_invitations").select("account_id,expires_at,revoked_at,sent_at,send_error,created_at").in("account_id", mine.map((a) => a.id)).order("created_at", { ascending: false }).then(ok) : [],
    teamsFor(ids),
    db().from("client_household_members").select("contact_id,household_id,relationship,client_households(name),contacts(first_name,last_name,email)").then(ok),
    db().from("employee_profiles").select("id,full_name,job_title,profile_id").order("sort_order").then(ok),
    db().from("advisor_aliases").select("name_key,redtail_name,employee_profile_id").then(ok),
    db().from("client_portal_settings").select("*").single().then(ok),
    pagesOff(),
    waitingSince(ids),
    openRequests(ids),
    photoVersions(ids),
  ]);
  type Member = { contact_id: string; household_id: string; relationship: string | null; client_households: { name: string } | null; contacts: { first_name: string | null; last_name: string | null; email: string | null } | null };
  const people = (members ?? []) as unknown as Member[];

  const clients: PortalClient[] = mine.map((a) => {
    const c = (contacts ?? []).find((x) => x.id === a.contact_id);
    const inv = (invites ?? []).find((i) => i.account_id === a.id);
    const m = people.find((p) => p.contact_id === a.contact_id);
    return {
      id: a.id, contactId: a.contact_id, name: c ? fullName(c) : "Unknown contact", email: c?.email ?? null,
      status: a.status, isTest: a.is_test,
      invite: a.status !== "invited" || !inv ? null : inv.revoked_at ? "revoked" : inv.send_error ? "failed" : new Date(inv.expires_at).getTime() < Date.now() ? "expired" : "sent",
      inviteSentAt: inv?.sent_at ?? null, termsAcceptedAt: a.terms_accepted_at, lastSeenAt: a.last_seen_at, waitingSince: waiting.get(a.contact_id) ?? null, wantsChange: asking.has(a.contact_id), photo: photos?.get(a.contact_id) ?? null, createdAt: a.created_at,
      planner: teams.get(a.contact_id)?.planner ?? null, csa: teams.get(a.contact_id)?.csa ?? null,
      household: m
        ? { id: m.household_id, name: m.client_households?.name ?? "Household",
            members: people.filter((p) => p.household_id === m.household_id).map((p) => ({ contactId: p.contact_id, name: p.contacts ? fullName(p.contacts) : "Unknown", relationship: p.relationship })) }
        : null,
    };
  });

  // Every advisor name Redtail has sent, matched or not (Admins only).
  const names = new Map<string, string>();
  if (isAdmin(actor)) {
    for (const a of aliases ?? []) names.set(a.name_key, a.redtail_name);
    for (let from = 0; ; from += 1000) {
      const page = ok(await db().from("contacts").select("id,custom_fields").not("redtail_id", "is", null).order("id").range(from, from + 999)) ?? [];
      for (const c of page) {
        const rt = (c.custom_fields as { redtail?: RedtailNames } | null)?.redtail;
        for (const n of [rt?.writing_advisor, rt?.servicing_advisor]) if (n?.trim()) names.set(key(n), n.trim());
      }
      if (page.length < 1000) break;
    }
  }
  return {
    clients,
    employees: (employees ?? []).map((e) => ({ id: e.id, name: e.full_name ?? "Team member", title: e.job_title, hasLogin: Boolean(e.profile_id) })),
    aliases: [...names].map(([k, name]) => ({ name, employeeId: ((aliases ?? []).find((a) => a.name_key === k)?.employee_profile_id as string) ?? null })).sort((a, b) => a.name.localeCompare(b.name)),
    settings: { enabled: settings!.enabled, termsBody: settings!.terms_body, termsVersion: settings!.terms_version, textAlerts: typeof settings!.text_alerts === "boolean" ? settings!.text_alerts : null, pagesOff: off },
    canInvite: isAdmin(actor),
    canConfigure: actor.role === ROLES.SUPER_ADMIN,
  };
}

/** Contacts to pick from. Admins only. Used for inviting and for linking family. */
export async function searchContacts(actor: Actor, q: string) {
  needAdmin(actor);
  const term = q.replace(/[^\p{L}\p{N}@.\-' ]/gu, "").trim().slice(0, 60);
  if (term.length < 2) return [];
  const pages = await Promise.all((["first_name", "last_name", "email"] as const).map((f) =>
    db().from("contacts").select("id,first_name,last_name,email").neq("status", "archived").ilike(f, `%${term}%`).limit(20).then(ok)));
  const found = new Map(pages.flatMap((p) => p ?? []).map((x) => [x.id as string, x]));
  return [...found.values()].slice(0, 20).map((x) => ({ id: x.id as string, name: fullName(x), email: (x.email as string) ?? null }));
}

export async function auditFor(actor: Actor, accountId: string): Promise<AuditRow[]> {
  const a = await loadAccount(accountId);
  await needVisible(actor, a.contact_id);
  const rows = ok(await db().from("client_audit_log").select("*").eq("contact_id", a.contact_id).order("created_at", { ascending: false }).limit(200)) ?? [];
  const ids = [...new Set(rows.map((r) => r.actor_id).filter(Boolean))];
  const people = ids.length ? ok(await db().from("profiles").select("id,full_name,email").in("id", ids)) ?? [] : [];
  return rows.map((r) => {
    const p = people.find((x) => x.id === r.actor_id);
    return { id: r.id, action: r.action, details: r.details ?? {}, at: r.created_at, actor: p?.full_name || p?.email || (r.actor_type === "client" ? "Client" : "System") };
  });
}

// ── Managing one client ──────────────────────────────────────────────────────
export async function setPaused(actor: Actor, accountId: string, paused: boolean) {
  needAdmin(actor);
  const a = await loadAccount(accountId);
  if (!a.profile_id) throw new Error("This client hasn't created a login yet.");
  ok(await db().from("client_accounts").update({ status: paused ? "paused" : "active", updated_at: new Date().toISOString() }).eq("id", a.id));
  await logClientEvent({ contactId: a.contact_id, actorId: actor.id, actorType: "staff", action: paused ? "paused" : "resumed" });
}

/** Lost phone. Removes the authenticator and ends every login, so the next sign-in sets up a new one. */
export async function resetTwoStep(actor: Actor, accountId: string, verified: boolean) {
  needAdmin(actor);
  if (!verified) throw new Error("Confirm you checked who they are first.");
  const a = await loadAccount(accountId);
  if (!a.profile_id) throw new Error("This client hasn't created a login yet.");
  const { data, error } = await db().auth.admin.mfa.listFactors({ userId: a.profile_id });
  if (error) throw error;
  // Logged first: a reset must never happen without a record.
  await logClientEvent({ contactId: a.contact_id, actorId: actor.id, actorType: "staff", action: "two_step_reset", details: { identity_checked: true } });
  for (const f of data.factors) {
    const r = await db().auth.admin.mfa.deleteFactor({ id: f.id, userId: a.profile_id });
    if (r.error) throw r.error;
  }
  // A login token already handed out still says "two-step done" until it expires. An old last-seen time ends it now.
  ok(await db().from("client_sessions").update({ last_seen_at: new Date(0).toISOString() }).eq("profile_id", a.profile_id));
}

export async function setTeam(actor: Actor, accountId: string, role: TeamRole, employeeId: string | null) {
  needAdmin(actor);
  const a = await loadAccount(accountId);
  if (role !== "planner" && role !== "csa") throw new Error("Unknown team role.");
  if (employeeId) ok(await db().from("client_team").upsert({ contact_id: a.contact_id, role, employee_profile_id: employeeId, updated_by: actor.id, updated_at: new Date().toISOString() }));
  else ok(await db().from("client_team").delete().eq("contact_id", a.contact_id).eq("role", role));
  await logClientEvent({ contactId: a.contact_id, actorId: actor.id, actorType: "staff", action: "team_changed", details: { role, employee_profile_id: employeeId } });
}

/** Put another contact in this client's household. Linking shares nothing by itself. */
export async function addFamily(actor: Actor, accountId: string, contactId: string, relationship: string) {
  needAdmin(actor);
  const a = await loadAccount(accountId);
  if (contactId === a.contact_id) throw new Error("Pick a different person.");
  const rows = ok(await db().from("client_household_members").select("contact_id,household_id").in("contact_id", [a.contact_id, contactId])) ?? [];
  if (rows.some((r) => r.contact_id === contactId)) throw new Error("That person is already in a household. Remove them from it first.");
  let household = rows.find((r) => r.contact_id === a.contact_id)?.household_id as string | undefined;
  if (!household) {
    const c = ok(await db().from("contacts").select("last_name").eq("id", a.contact_id).single());
    household = ok(await db().from("client_households").insert({ name: `${c!.last_name || "New"} household`, created_by: actor.id }).select("id").single())!.id as string;
    ok(await db().from("client_household_members").insert({ contact_id: a.contact_id, household_id: household }));
  }
  ok(await db().from("client_household_members").insert({ contact_id: contactId, household_id: household, relationship: relationship.trim().slice(0, 60) || null }));
  for (const id of [a.contact_id, contactId]) await logClientEvent({ contactId: id, actorId: actor.id, actorType: "staff", action: "family_linked", details: { with: id === contactId ? a.contact_id : contactId } });
}

export async function removeFamily(actor: Actor, accountId: string, contactId: string) {
  needAdmin(actor);
  const a = await loadAccount(accountId);
  const me = ok(await db().from("client_household_members").select("household_id").eq("contact_id", a.contact_id).maybeSingle());
  if (!me) return;
  // Files shared between them stop being shared first, so a failure part-way never leaves access behind.
  const others = ok(await db().from("client_household_members").select("contact_id").eq("household_id", me.household_id).neq("contact_id", contactId)) ?? [];
  if (ok(await db().from("client_household_members").select("contact_id").eq("household_id", me.household_id).eq("contact_id", contactId).maybeSingle())) await endFamilyShares(contactId, others.map((o) => o.contact_id as string));
  ok(await db().from("client_household_members").delete().eq("contact_id", contactId).eq("household_id", me.household_id));
  const left = ok(await db().from("client_household_members").select("contact_id").eq("household_id", me.household_id)) ?? [];
  if (left.length < 2) ok(await db().from("client_households").delete().eq("id", me.household_id));
  for (const id of new Set([a.contact_id, contactId])) await logClientEvent({ contactId: id, actorId: actor.id, actorType: "staff", action: "family_unlinked", details: { removed: contactId } });
}

// ── Settings ─────────────────────────────────────────────────────────────────
export async function saveAlias(actor: Actor, name: string, employeeId: string | null) {
  needAdmin(actor);
  if (!name.trim()) throw new Error("Name is required.");
  if (employeeId) ok(await db().from("advisor_aliases").upsert({ name_key: key(name), redtail_name: name.trim(), employee_profile_id: employeeId, updated_at: new Date().toISOString() }));
  else ok(await db().from("advisor_aliases").delete().eq("name_key", key(name)));
  await logClientEvent({ contactId: null, actorId: actor.id, actorType: "staff", action: "advisor_match_changed", details: { name, employee_profile_id: employeeId } });
}

/** New wording raises the version, so every client is asked to accept again. */
export async function saveSettings(actor: Actor, input: { enabled: boolean; termsBody: string; textAlerts: boolean | null }) {
  if (actor.role !== ROLES.SUPER_ADMIN) throw new Error("Only a Super Admin can do that.");
  const body = input.termsBody.trim().slice(0, 60_000);
  if (input.enabled && body.length < 200) throw new Error("Add the compliance-approved terms before turning the portal on.");
  const cur = ok(await db().from("client_portal_settings").select("terms_body,terms_version").single())!;
  const changed = body !== cur.terms_body;
  ok(await db().from("client_portal_settings").update({
    enabled: input.enabled, terms_body: body, ...(input.textAlerts === null ? {} : { text_alerts: input.textAlerts }), terms_version: cur.terms_version + (changed ? 1 : 0), updated_by: actor.id, updated_at: new Date().toISOString(),
  }).eq("id", true));
  await logClientEvent({ contactId: null, actorId: actor.id, actorType: "staff", action: "portal_settings_changed", details: { enabled: input.enabled, text_alerts: input.textAlerts, terms_changed: changed } });
}
