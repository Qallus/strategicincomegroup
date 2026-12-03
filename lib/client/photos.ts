import "server-only";
import sharp from "sharp";
import { logClientEvent, type ClientIdentity } from "./access";
import { db, loadAccount, needVisible, ok, type Actor } from "./admin";
import { notReady } from "./documents";
import { checkFile } from "./files";
import { ClientApiError } from "./guard";

// Profile photos. Private: seen only by the client and staff who may open that client.
// Every photo is redrawn here, which drops hidden details such as where it was taken.

const BUCKET = "client-photos";
const SIZE = 512;
const DAILY = 10;
const UUID = /^[0-9a-f-]{36}$/i;
export const MAX_PHOTO = 8 * 1024 * 1024;

const version = (path: string) => path.split("/").pop()!.replace(".webp", "");

/** contactId → version. Undefined until the photos SQL file has been run. */
export async function photoVersions(contactIds: string[]): Promise<Map<string, string> | undefined> {
  if (!contactIds.length) return new Map();
  const { data, error } = await db().from("client_photos").select("contact_id,storage_path").in("contact_id", contactIds);
  if (notReady(error)) return undefined;
  if (error) throw error;
  return new Map((data ?? []).map((r) => [r.contact_id as string, version(r.storage_path as string)]));
}

/** The signed-in client's own photo. `ready` is false until the photos SQL file has been run. */
export async function ownPhoto(contactId: string): Promise<{ ready: boolean; src: string | null }> {
  const v = await photoVersions([contactId]);
  const mine = v?.get(contactId);
  return { ready: Boolean(v), src: mine ? `/api/client/photo?v=${mine}` : null };
}

const pathOf = async (contactId: string) => (ok(await db().from("client_photos").select("storage_path").eq("contact_id", contactId).maybeSingle())?.storage_path as string | undefined) ?? null;

async function read(contactId: string) {
  const path = await pathOf(contactId);
  if (!path) throw new ClientApiError("No photo.", 404);
  const { data, error } = await db().storage.from(BUCKET).download(path);
  if (error || !data) throw new ClientApiError("No photo.", 404);
  return new Uint8Array(await data.arrayBuffer());
}

async function erase(contactId: string) {
  const path = await pathOf(contactId);
  if (!path) return false;
  ok(await db().from("client_photos").delete().eq("contact_id", contactId).eq("storage_path", path));
  const { error } = await db().storage.from(BUCKET).remove([path]);
  if (error) console.error("[client photos] remove", error);
  return true;
}

// ── Client ───────────────────────────────────────────────────────────────────
export const readOwn = (me: ClientIdentity) => read(me.contactId);

export async function savePhoto(me: ClientIdentity, bytes: Uint8Array, ip: string | null) {
  const bad = new ClientApiError("We can't use that photo. Please try a JPG or PNG.", 400);
  if (bytes.length > MAX_PHOTO) throw new ClientApiError("That photo is too big. Please pick a smaller one.", 413);
  const c = checkFile(bytes);
  if (!c.ok || !["jpg", "png", "webp"].includes(c.ext)) throw bad;
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const { count, error } = await db().from("client_audit_log").select("id", { count: "exact", head: true }).eq("contact_id", me.contactId).eq("action", "photo_changed").gte("created_at", since);
  if (error) throw error;
  if ((count ?? 0) >= DAILY) throw new ClientApiError("That's a lot of photos for one day. Please try again tomorrow.", 429);

  const old = await pathOf(me.contactId);
  let out: Buffer;
  try {
    out = await sharp(bytes, { limitInputPixels: 50_000_000 }).rotate().resize(SIZE, SIZE, { fit: "cover" }).flatten({ background: "#ffffff" }).webp({ quality: 85 }).toBuffer();
  } catch {
    throw bad;
  }
  const path = `${me.contactId}/${crypto.randomUUID()}.webp`;
  const up = await db().storage.from(BUCKET).upload(path, out, { contentType: "image/webp", upsert: false });
  if (up.error) throw up.error;
  const row = await db().from("client_photos").upsert({ contact_id: me.contactId, storage_path: path, updated_at: new Date().toISOString() }, { onConflict: "contact_id" });
  if (row.error) {
    await db().storage.from(BUCKET).remove([path]);
    throw row.error;
  }
  if (old) {
    const gone = await db().storage.from(BUCKET).remove([old]);
    if (gone.error) console.error("[client photos] remove old", gone.error);
  }
  await logClientEvent({ contactId: me.contactId, actorId: me.profileId, actorType: "client", action: "photo_changed", ip });
}

export async function removeOwn(me: ClientIdentity, ip: string | null) {
  if (await erase(me.contactId)) await logClientEvent({ contactId: me.contactId, actorId: me.profileId, actorType: "client", action: "photo_removed", ip });
}

// ── Staff ────────────────────────────────────────────────────────────────────
async function visible(actor: Actor, accountId: string) {
  if (!UUID.test(accountId)) throw new Error("Client not found.");
  const a = await loadAccount(accountId);
  await needVisible(actor, a.contact_id);
  return a.contact_id;
}
export const staffRead = async (actor: Actor, accountId: string) => read(await visible(actor, accountId));
export async function staffRemove(actor: Actor, accountId: string) {
  const contactId = await visible(actor, accountId);
  if (await erase(contactId)) await logClientEvent({ contactId, actorId: actor.id, actorType: "staff", action: "photo_removed" });
}
