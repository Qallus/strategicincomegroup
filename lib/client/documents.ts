import "server-only";
import { createDashboardNotification } from "@/lib/notifications/notify";
import { logClientEvent, type ClientIdentity } from "./access";
import { db, fullName, loadAccount, needVisible, ok, teamsFor, type Actor } from "./admin";
import { checkFile, cleanName, isCategory, titleOf } from "./files";
import { ClientApiError } from "./guard";
import type { ClientDoc, StaffDoc } from "./types";

// The private client vault. A file opens only through these functions: check access, log it,
// then hand out a link that stops working after 60 seconds. Nothing is ever deleted here.

const BUCKET = "client-vault";
const UUID = /^[0-9a-f-]{36}$/i;
const DAILY_UPLOADS = 40;
/** The phase 4 SQL file hasn't been run yet. */
export const notReady = (e: unknown) => ["42P01", "PGRST205"].includes((e as { code?: string } | null)?.code ?? "");

type Doc = {
  id: string; contact_id: string; task_id: string | null; title: string; category: string; file_name: string; mime: string; size_bytes: number;
  storage_path: string; source: "staff" | "client" | "cloud"; scan_status: string; created_at: string;
};

/** Everyone in this person's household, without them. */
export async function familyOf(contactId: string): Promise<{ contactId: string; name: string }[]> {
  const me = ok(await db().from("client_household_members").select("household_id").eq("contact_id", contactId).maybeSingle());
  if (!me) return [];
  const rows = ok(await db().from("client_household_members").select("contact_id, c:contacts(first_name,last_name,email)").eq("household_id", me.household_id).neq("contact_id", contactId)) ?? [];
  return (rows as unknown as { contact_id: string; c: { first_name: string; last_name: string; email: string } | null }[]).map((r) => ({ contactId: r.contact_id, name: r.c ? fullName(r.c) : "Family member" }));
}

/** What this person may see: shared with them, and the owner is them or still in their household. */
async function visible(contactId: string, id?: string): Promise<(Doc & { viewed_at: string | null })[]> {
  let q = db().from("client_document_shares").select("viewed_at, d:client_documents!inner(*)").eq("contact_id", contactId).is("removed_at", null).order("shared_at", { ascending: false }).limit(500);
  if (id) q = q.eq("document_id", id);
  const [rows, family] = await Promise.all([q.then(ok), familyOf(contactId)]);
  const owners = new Set([contactId, ...family.map((f) => f.contactId)]);
  return ((rows ?? []) as unknown as { viewed_at: string | null; d: Doc }[]).filter((r) => owners.has(r.d.contact_id) && r.d.scan_status !== "blocked").map((r) => ({ ...r.d, viewed_at: r.viewed_at }));
}

export async function clientDocs(contactId: string): Promise<ClientDoc[] | null> {
  try {
    const [docs, family] = await Promise.all([visible(contactId), familyOf(contactId)]);
    return docs.map((d) => ({
      id: d.id, title: d.title, fileName: d.file_name, category: d.category, size: d.size_bytes, at: d.created_at, isNew: !d.viewed_at && d.source !== "client",
      from: d.contact_id !== contactId ? family.find((f) => f.contactId === d.contact_id)?.name ?? "Family" : d.source === "client" ? "You" : "SIG",
    }));
  } catch (e) {
    if (notReady(e)) return null;
    throw e;
  }
}

async function link(d: Doc, download: boolean) {
  const { data, error } = await db().storage.from(BUCKET).createSignedUrl(d.storage_path, 60, download || !/^(application\/pdf|image\/(png|jpeg|webp))$/.test(d.mime) ? { download: d.file_name } : undefined);
  if (error || !data) throw new ClientApiError("We couldn't open that file. Please try again.", 502);
  return data.signedUrl;
}

export async function openClientDoc(me: ClientIdentity, id: string, download: boolean, ip: string | null) {
  const d = UUID.test(id) ? (await visible(me.contactId, id))[0] : undefined;
  if (!d) throw new ClientApiError("File not found.", 404);
  await logClientEvent({ contactId: me.contactId, actorId: me.profileId, actorType: "client", action: "document_opened", details: { document_id: d.id, title: d.title, owner: d.contact_id, download }, ip });
  if (!d.viewed_at) await db().from("client_document_shares").update({ viewed_at: new Date().toISOString() }).eq("document_id", d.id).eq("contact_id", me.contactId);
  return link(d, download);
}

type NewFile = { contactId: string; bytes: Uint8Array; name: string; title?: string; category: string; source: Doc["source"]; by: string; taskId?: string | null };
async function store(f: NewFile): Promise<Doc> {
  if (!isCategory(f.category)) throw new ClientApiError("Please pick a category.", 400);
  const c = checkFile(f.bytes);
  if (!c.ok) throw new ClientApiError(c.error, 400);
  const fileName = cleanName(f.name, c.ext);
  const path = `${f.contactId}/${crypto.randomUUID()}.${c.ext}`;
  const up = await db().storage.from(BUCKET).upload(path, f.bytes, { contentType: c.mime, upsert: false });
  if (up.error) throw up.error;
  const row = await db().from("client_documents").insert({
    contact_id: f.contactId, task_id: f.taskId ?? null, title: (f.title?.trim() || titleOf(fileName)).slice(0, 200), category: f.category, file_name: fileName, mime: c.mime, size_bytes: f.bytes.length, storage_path: path, source: f.source, uploaded_by: f.by,
  }).select("*").single();
  if (row.error) {
    // Never listed anywhere, so remove the stray copy.
    await db().storage.from(BUCKET).remove([path]);
    throw row.error;
  }
  return row.data as unknown as Doc;
}

export async function clientUpload(me: ClientIdentity, f: { bytes: Uint8Array; name: string; category: string; taskId: string | null }, ip: string | null) {
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const { count, error } = await db().from("client_documents").select("id", { count: "exact", head: true }).eq("contact_id", me.contactId).eq("source", "client").gte("created_at", since);
  if (error) throw notReady(error) ? new ClientApiError("Uploads aren't ready yet. Please call us.", 503) : error;
  if ((count ?? 0) >= DAILY_UPLOADS) throw new ClientApiError("That's a lot of files for one day. Please call us.", 429);
  if (f.taskId) {
    const t = UUID.test(f.taskId) ? ok(await db().from("client_tasks").select("id").eq("id", f.taskId).eq("contact_id", me.contactId).eq("status", "open").maybeSingle()) : null;
    if (!t) throw new ClientApiError("That to-do is no longer open.", 404);
  }
  const d = await store({ ...f, contactId: me.contactId, source: "client", by: me.profileId });
  ok(await db().from("client_document_shares").insert({ document_id: d.id, contact_id: me.contactId, shared_by: me.profileId, viewed_at: new Date().toISOString() }));
  await logClientEvent({ contactId: me.contactId, actorId: me.profileId, actorType: "client", action: "document_uploaded", details: { document_id: d.id, title: d.title, category: d.category }, ip });
  return d;
}

/** Tell the client's planner and CSA. With no linked login, it goes to the shared list. */
export async function tellTeam(me: ClientIdentity, type: "client_file" | "client_task" | "client_change", title: string) {
  try {
    const t = (await teamsFor([me.contactId])).get(me.contactId);
    const ids = [t?.planner?.employeeId, t?.csa?.employeeId].filter(Boolean) as string[];
    const people = ids.length ? ok(await db().from("employee_profiles").select("profile_id").in("id", ids)) ?? [] : [];
    const c = ok(await db().from("contacts").select("first_name,last_name,email").eq("id", me.contactId).single())!;
    const to = [...new Set(people.map((p) => p.profile_id as string | null).filter(Boolean))] as string[];
    // The shared list is seen by every staff member, so it doesn't name the client.
    for (const userId of to.length ? to : [null]) await createDashboardNotification({ type, title: userId ? `${fullName(c)} ${title}` : type === "client_file" ? "A client sent a file" : type === "client_task" ? "A client finished a to-do" : "A client asked to change their details", message: "Open it in Client Portal.", userId, category: "clients", metadata: { href: `/dashboard/client-portal/${me.accountId}/files${type === "client_change" ? "?tab=plan" : type === "client_task" ? "?tab=tasks" : ""}` } });
  } catch (e) {
    console.error("[client files] notify", e);
  }
}

// ── Staff ────────────────────────────────────────────────────────────────────
async function client(actor: Actor, accountId: string) {
  if (!UUID.test(accountId)) throw new Error("Client not found.");
  const a = await loadAccount(accountId);
  await needVisible(actor, a.contact_id);
  return a.contact_id;
}
async function staffDoc(actor: Actor, accountId: string, id: string) {
  const contactId = await client(actor, accountId);
  const d = UUID.test(id) ? (ok(await db().from("client_documents").select("*").eq("id", id).eq("contact_id", contactId).maybeSingle()) as unknown as Doc | null) : null;
  if (!d) throw new Error("File not found.");
  return { contactId, d };
}

export async function staffDocs(actor: Actor, accountId: string): Promise<{ docs: StaffDoc[]; people: { contactId: string; name: string }[] }> {
  const contactId = await client(actor, accountId);
  const [rows, family, me] = await Promise.all([
    db().from("client_documents").select("*, s:client_document_shares(contact_id,removed_at,viewed_at)").eq("contact_id", contactId).order("created_at", { ascending: false }).limit(1000).then(ok),
    familyOf(contactId),
    db().from("contacts").select("first_name,last_name,email").eq("id", contactId).single().then(ok),
  ]);
  const people = [{ contactId, name: fullName(me!) }, ...family];
  return {
    people,
    docs: ((rows ?? []) as unknown as (Doc & { s: { contact_id: string; removed_at: string | null; viewed_at: string | null }[] })[]).map((d) => {
      const live = d.s.filter((x) => !x.removed_at && people.some((p) => p.contactId === x.contact_id));
      return { id: d.id, title: d.title, fileName: d.file_name, category: d.category, size: d.size_bytes, at: d.created_at, source: d.source, scanned: d.scan_status === "clean", sharedWith: live.map((x) => x.contact_id), opened: live.some((x) => x.contact_id === contactId && x.viewed_at) };
    }),
  };
}

export async function staffUpload(actor: Actor, accountId: string, f: { bytes: Uint8Array; name: string; title: string; category: string; source?: "staff" | "cloud" }) {
  const contactId = await client(actor, accountId);
  const d = await store({ ...f, contactId, source: f.source ?? "staff", by: actor.id });
  ok(await db().from("client_document_shares").insert({ document_id: d.id, contact_id: contactId, shared_by: actor.id }));
  await logClientEvent({ contactId, actorId: actor.id, actorType: "staff", action: "document_shared", details: { document_id: d.id, title: d.title, with: contactId, source: d.source } });
  return d;
}

/** Share with, or hide from, the client or one family member. Hiding keeps the file. */
export async function setShare(actor: Actor, accountId: string, id: string, who: string, on: boolean) {
  const { contactId, d } = await staffDoc(actor, accountId, id);
  if (on && who !== contactId && !(await familyOf(contactId)).some((f) => f.contactId === who)) throw new Error("Link that person as family first.");
  if (on) ok(await db().from("client_document_shares").upsert({ document_id: d.id, contact_id: who, shared_by: actor.id, shared_at: new Date().toISOString(), removed_at: null }, { onConflict: "document_id,contact_id" }));
  else ok(await db().from("client_document_shares").update({ removed_at: new Date().toISOString() }).eq("document_id", d.id).eq("contact_id", who).is("removed_at", null));
  for (const c of new Set([contactId, who])) await logClientEvent({ contactId: c, actorId: actor.id, actorType: "staff", action: on ? "document_shared" : "document_hidden", details: { document_id: d.id, title: d.title, with: who } });
}

export async function staffOpen(actor: Actor, accountId: string, id: string) {
  const { contactId, d } = await staffDoc(actor, accountId, id);
  await logClientEvent({ contactId, actorId: actor.id, actorType: "staff", action: "document_opened", details: { document_id: d.id, title: d.title } });
  // Files clients send aren't virus-checked yet, so they always download instead of opening here.
  return link(d, d.source === "client");
}

export async function staffBytes(actor: Actor, accountId: string, id: string) {
  const { contactId, d } = await staffDoc(actor, accountId, id);
  const { data, error } = await db().storage.from(BUCKET).download(d.storage_path);
  if (error || !data) throw new Error("We couldn't read that file.");
  return { contactId, d, bytes: new Uint8Array(await data.arrayBuffer()) };
}

/** When family is unlinked, sharing between them ends for good, even if they're linked again. */
export async function endFamilyShares(a: string, others: string[]) {
  if (!others.length) return;
  for (const [owners, viewers] of [[[a], others], [others, [a]]]) {
    const docs = await db().from("client_documents").select("id").in("contact_id", owners);
    if (docs.error) {
      if (notReady(docs.error)) return;
      throw docs.error;
    }
    const ids = (docs.data ?? []).map((x) => x.id as string);
    for (let i = 0; i < ids.length; i += 100) ok(await db().from("client_document_shares").update({ removed_at: new Date().toISOString() }).in("document_id", ids.slice(i, i + 100)).in("contact_id", viewers).is("removed_at", null));
  }
}
