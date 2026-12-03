import "server-only";
import { logClientEvent, type ClientIdentity } from "./access";
import { db, loadAccount, needVisible, ok, type Actor } from "./admin";
import { notReady } from "./documents";
import { ClientApiError } from "./guard";
import type { ClientTask } from "./types";

// Requests from SIG to a client, such as "Upload your 2026 tax return".

const UUID = /^[0-9a-f-]{36}$/i;
type Row = { id: string; title: string; details: string | null; due_on: string | null; wants_file: boolean; status: ClientTask["status"]; completed_at: string | null };
const toTask = (t: Row): ClientTask => ({ id: t.id, title: t.title, details: t.details, due: t.due_on, wantsFile: t.wants_file, status: t.status, doneAt: t.completed_at });

async function tasksOf(contactId: string) {
  const { data, error } = await db().from("client_tasks").select("*").eq("contact_id", contactId).order("due_on", { ascending: true, nullsFirst: false }).order("created_at").limit(500);
  if (error) throw error;
  return ((data ?? []) as unknown as Row[]).map(toTask);
}

export async function clientTasks(contactId: string): Promise<ClientTask[] | null> {
  try {
    return (await tasksOf(contactId)).filter((t) => t.status !== "canceled");
  } catch (e) {
    if (notReady(e)) return null;
    throw e;
  }
}

/** Only this client's own open to-do. Two clicks at once count once. */
export async function finishTask(me: ClientIdentity, id: string, ip: string | null): Promise<string> {
  const now = new Date().toISOString();
  const t = UUID.test(id) ? ok(await db().from("client_tasks").update({ status: "done", completed_at: now, updated_at: now }).eq("id", id).eq("contact_id", me.contactId).eq("status", "open").select("title").maybeSingle()) : null;
  if (!t) throw new ClientApiError("That to-do is no longer open.", 404);
  await logClientEvent({ contactId: me.contactId, actorId: me.profileId, actorType: "client", action: "task_done", details: { task_id: id, title: t.title }, ip });
  return t.title as string;
}

export async function taskWantsFile(me: ClientIdentity, id: string) {
  const t = UUID.test(id) ? ok(await db().from("client_tasks").select("wants_file").eq("id", id).eq("contact_id", me.contactId).maybeSingle()) : null;
  return Boolean(t?.wants_file);
}

// ── Staff ────────────────────────────────────────────────────────────────────
async function client(actor: Actor, accountId: string) {
  if (!UUID.test(accountId)) throw new Error("Client not found.");
  const a = await loadAccount(accountId);
  await needVisible(actor, a.contact_id);
  return a.contact_id;
}
export async function staffTasks(actor: Actor, accountId: string) {
  return tasksOf(await client(actor, accountId));
}
export async function saveTask(actor: Actor, accountId: string, b: { title: string; details: string; due: string; wantsFile: boolean }) {
  const contactId = await client(actor, accountId);
  const title = b.title.trim().slice(0, 200);
  if (!title) throw new Error("Please add a title.");
  if (b.due && !/^\d{4}-\d{2}-\d{2}$/.test(b.due)) throw new Error("Please pick a date.");
  ok(await db().from("client_tasks").insert({ contact_id: contactId, title, details: b.details.trim().slice(0, 2000) || null, due_on: b.due || null, wants_file: b.wantsFile, created_by: actor.id }));
  await logClientEvent({ contactId, actorId: actor.id, actorType: "staff", action: "task_added", details: { title } });
}
export async function setTask(actor: Actor, accountId: string, id: string, status: string) {
  const contactId = await client(actor, accountId);
  if (!["open", "done", "canceled"].includes(status) || !UUID.test(id)) throw new Error("Unknown to-do.");
  const now = new Date().toISOString();
  const t = ok(await db().from("client_tasks").update({ status, completed_at: status === "done" ? now : null, updated_at: now }).eq("id", id).eq("contact_id", contactId).select("title").maybeSingle());
  if (!t) throw new Error("To-do not found.");
  await logClientEvent({ contactId, actorId: actor.id, actorType: "staff", action: `task_${status === "open" ? "reopened" : status === "done" ? "done" : "canceled"}`, details: { task_id: id, title: t.title } });
}
