import "server-only";
import { appUrl, emailShell } from "@/lib/booking/notify";
import { sendSmtpEmail } from "@/lib/email/smtp";
import { createDashboardNotification } from "@/lib/notifications/notify";
import { CONTACT } from "@/lib/public-site/site-data";
import { sendPushToUser } from "@/lib/push/web-push";
import { logClientEvent, type ClientIdentity } from "./access";
import { db, fullName, loadAccount, needVisible, ok, teamsFor, type Actor } from "./admin";
import { clientUpload, notReady, staffUpload } from "./documents";
import { ClientApiError } from "./guard";
import type { ClientMessage, MessagePage } from "./types";

// A client's private conversation with their SIG team. Who the client is always comes from the
// login; staff must be an Admin or on that client's team. Messages are never edited or erased.

const UUID = /^[0-9a-f-]{36}$/i;
const PAGE = 100;
const HOURLY = 60;
const QUIET = 10 * 60_000;
type Row = { id: string; sender_type: "client" | "staff"; sender_id: string | null; sender_name: string; body: string; created_at: string; d: { id: string; title: string } | null };
type File_ = { bytes: Uint8Array; name: string } | null;

async function page(contactId: string, viewer: "client" | "staff", before: string | null): Promise<MessagePage> {
  let q = db().from("client_messages").select("id,sender_type,sender_id,sender_name,body,created_at,d:client_documents(id,title)").eq("contact_id", contactId).order("created_at", { ascending: false }).order("id").limit(PAGE + 1);
  if (before && !Number.isNaN(Date.parse(before))) q = q.lt("created_at", before);
  const rows = (ok(await q) ?? []) as unknown as Row[];
  let files = rows.flatMap((r) => (r.d ? [r.d.id] : []));
  if (viewer === "client" && files.length) {
    // A file hidden later stays hidden here too.
    const open = ok(await db().from("client_document_shares").select("document_id").eq("contact_id", contactId).is("removed_at", null).in("document_id", files)) ?? [];
    files = open.map((o) => o.document_id as string);
  }
  const messages: ClientMessage[] = rows.slice(0, PAGE).reverse().map((r) => ({
    id: r.id, from: r.sender_type, name: r.sender_name, body: r.body, at: r.created_at,
    file: r.d ? (files.includes(r.d.id) ? { id: r.d.id, title: r.d.title } : { id: null, title: "File no longer shared" }) : null,
  }));
  return { messages, more: rows.length > PAGE };
}

async function insert(m: { contactId: string; type: "client" | "staff"; by: string; name: string; body: string; documentId: string | null }) {
  ok(await db().from("client_messages").insert({ contact_id: m.contactId, sender_type: m.type, sender_id: m.by, sender_name: m.name, body: m.body, document_id: m.documentId }));
}
const clean = (body: string, file: File_) => {
  const text = body.replace(/\u0000/g, "").trim();
  if (!text && !file) throw new ClientApiError("Please write a message.", 400);
  if (text.length > 5000) throw new ClientApiError("That message is too long. Please split it in two.", 400);
  return text;
};

// ── Client ───────────────────────────────────────────────────────────────────
export async function clientThread(contactId: string, before: string | null = null): Promise<MessagePage | null> {
  try {
    return await page(contactId, "client", before);
  } catch (e) {
    if (notReady(e)) return null;
    throw e;
  }
}

export async function unreadForClient(contactId: string, profileId: string) {
  const r = await db().from("client_message_reads").select("last_read_at").eq("contact_id", contactId).eq("profile_id", profileId).maybeSingle();
  if (r.error) {
    if (notReady(r.error)) return 0;
    throw r.error;
  }
  let q = db().from("client_messages").select("id", { count: "exact", head: true }).eq("contact_id", contactId).eq("sender_type", "staff");
  if (r.data) q = q.gt("created_at", r.data.last_read_at as string);
  const { count, error } = await q;
  if (error && !notReady(error)) throw error;
  return count ?? 0;
}
/** Read up to one message, by that message's own time: a wrong clock can't hide new ones, and one that just arrived stays new. */
export async function readByClient(me: ClientIdentity, messageId: string) {
  const m = UUID.test(messageId) ? ok(await db().from("client_messages").select("created_at").eq("id", messageId).eq("contact_id", me.contactId).maybeSingle()) : null;
  if (!m) throw new ClientApiError("Message not found.", 404);
  const was = ok(await db().from("client_message_reads").select("last_read_at").eq("contact_id", me.contactId).eq("profile_id", me.profileId).maybeSingle());
  if (was && Date.parse(was.last_read_at as string) > Date.parse(m.created_at as string)) return;
  ok(await db().from("client_message_reads").upsert({ contact_id: me.contactId, profile_id: me.profileId, last_read_at: m.created_at }));
}

export async function clientSend(me: ClientIdentity, body: string, file: File_, ip: string | null) {
  const text = clean(body, file);
  const { count, error } = await db().from("client_messages").select("id", { count: "exact", head: true }).eq("contact_id", me.contactId).eq("sender_type", "client").gte("created_at", new Date(Date.now() - 3_600_000).toISOString());
  if (error) throw error;
  if ((count ?? 0) >= HOURLY) throw new ClientApiError("That's a lot of messages. Please call us.", 429);
  const c = ok(await db().from("contacts").select("first_name,last_name,email").eq("id", me.contactId).single())!;
  const last = ok(await db().from("client_messages").select("sender_type,created_at").eq("contact_id", me.contactId).order("created_at", { ascending: false }).limit(1).maybeSingle());
  const d = file ? await clientUpload(me, { ...file, category: "other", taskId: null }, ip) : null;
  await insert({ contactId: me.contactId, type: "client", by: me.profileId, name: fullName(c), body: text, documentId: d?.id ?? null });
  await logClientEvent({ contactId: me.contactId, actorId: me.profileId, actorType: "client", action: "message_sent", ip });
  // Several messages in a row alert the team once.
  return last?.sender_type === "client" && Date.now() - Date.parse(last.created_at as string) < QUIET ? null : () => alertTeam(me, fullName(c));
}

async function alertTeam(me: ClientIdentity, name: string) {
  const href = `/dashboard/client-portal/${me.accountId}/files?tab=messages`;
  const t = (await teamsFor([me.contactId])).get(me.contactId);
  const ids = [t?.planner?.employeeId, t?.csa?.employeeId].filter(Boolean) as string[];
  const people = ids.length ? ok(await db().from("employee_profiles").select("profile_id,email").in("id", ids)) ?? [] : [];
  const logins = [...new Set(people.map((p) => p.profile_id as string | null).filter(Boolean))] as string[];
  // The shared list and the email don't name the client.
  for (const userId of logins.length ? logins : [null]) await createDashboardNotification({ type: "client_message", title: userId ? `New message from ${name}` : "A client sent a message", message: "Open it in Client Portal.", userId, category: "clients", metadata: { href } });
  for (const id of logins) await sendPushToUser(id, { title: "SIG Client Portal", body: "A client sent you a message.", url: href, tag: `client-message-${me.accountId}` }).catch(() => 0);
  const emails = [...new Set(people.map((p) => (p.email as string | null)?.trim().toLowerCase()).filter(Boolean))] as string[];
  for (const to of emails.length ? emails : [CONTACT.email]) {
    await sendSmtpEmail({
      to, subject: "A client sent you a message",
      html: emailShell({ preheader: "Open it in Client Portal.", heading: "A client sent you a message", intro: "Sign in to the SIG dashboard to read it and reply.", rows: [], cta: { label: "Open the message", href: `${appUrl()}${href}` }, footer: "Please reply in the dashboard, not by email." }),
      text: `A client sent you a message. Open it: ${appUrl()}${href}`,
    }).catch((e) => console.error("[client messages] email", e instanceof Error ? e.message : e));
  }
}

// ── Staff ────────────────────────────────────────────────────────────────────
async function client(actor: Actor, accountId: string) {
  if (!UUID.test(accountId)) throw new Error("Client not found.");
  const a = await loadAccount(accountId);
  await needVisible(actor, a.contact_id);
  return a;
}

export async function staffThread(actor: Actor, accountId: string, before: string | null): Promise<MessagePage> {
  const { contact_id: contactId } = await client(actor, accountId);
  // Every staff reader is on record (once per half hour, since the page refreshes itself).
  const since = new Date(Date.now() - 30 * 60_000).toISOString();
  const { count, error } = await db().from("client_audit_log").select("id", { count: "exact", head: true }).eq("contact_id", contactId).eq("actor_id", actor.id).eq("action", "messages_opened").gte("created_at", since);
  if (error) throw error;
  const out = await page(contactId, "staff", before);
  if (!count) await logClientEvent({ contactId, actorId: actor.id, actorType: "staff", action: "messages_opened" });
  return out;
}

export async function staffSend(actor: Actor, accountId: string, body: string, file: File_) {
  const a = await client(actor, accountId);
  if (a.status !== "active") throw new Error("This client can't sign in right now, so they wouldn't see it.");
  const text = clean(body, file);
  const [e, p] = await Promise.all([
    db().from("employee_profiles").select("full_name").eq("profile_id", actor.id).maybeSingle().then(ok),
    db().from("profiles").select("first_name,last_name,email").eq("id", actor.id).maybeSingle().then(ok),
  ]);
  // Asked before any file is saved, so a missing table can't leave a stray file.
  ok(await db().from("client_messages").select("id").limit(1));
  const d = file ? await staffUpload(actor, accountId, { ...file, title: "", category: "other" }) : null;
  await insert({ contactId: a.contact_id, type: "staff", by: actor.id, name: (e?.full_name as string | null) || [p?.first_name, p?.last_name].filter(Boolean).join(" ") || "SIG team", body: text, documentId: d?.id ?? null });
  await logClientEvent({ contactId: a.contact_id, actorId: actor.id, actorType: "staff", action: "message_sent" });
  return a.contact_id;
}

/** Who spoke last in each conversation, so staff can see who's waiting. */
export async function waitingSince(contactIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!contactIds.length) return out;
  const { data, error } = await db().from("client_messages").select("contact_id,sender_type,created_at").in("contact_id", contactIds).order("created_at", { ascending: false }).limit(1000);
  if (error) {
    if (notReady(error)) return out;
    throw error;
  }
  const seen = new Set<string>();
  for (const m of data ?? []) {
    if (seen.has(m.contact_id)) continue;
    seen.add(m.contact_id);
    if (m.sender_type === "client") out.set(m.contact_id, m.created_at);
  }
  return out;
}
