import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { graph, GraphError, microsoftConfig } from "@/lib/microsoft/graph";
import type { CloudDrive, CloudItem, ClientFolder, FolderSuggestion } from "./types";

// Cloud = SIG's SharePoint site ("SIG Files") + the person's own OneDrive, through Microsoft
// Graph as the signed-in staff member (lib/microsoft/graph.ts). Nothing is copied into SIG's
// database except which folder belongs to which client (cloud_client_folders).

type GraphItem = {
  id: string;
  name: string;
  size?: number;
  webUrl?: string;
  createdDateTime?: string;
  lastModifiedDateTime?: string;
  createdBy?: { user?: { displayName?: string } };
  lastModifiedBy?: { user?: { displayName?: string } };
  folder?: { childCount?: number };
  file?: { mimeType?: string };
  package?: { type?: string };
  parentReference?: { driveId?: string; id?: string; path?: string };
};

const SELECT = "id,name,size,webUrl,createdDateTime,lastModifiedDateTime,createdBy,lastModifiedBy,folder,file,package,parentReference";

/** "/drives/x/root:/Clients/Smith" → "/Clients/Smith" ("" at the root). */
const relPath = (p?: string) => {
  if (!p) return "";
  const i = p.indexOf("root:");
  return i < 0 ? "" : decodeURIComponent(p.slice(i + 5));
};

export function toItem(g: GraphItem, driveId: string): CloudItem {
  const parentPath = relPath(g.parentReference?.path);
  return {
    id: g.id,
    driveId: g.parentReference?.driveId ?? driveId,
    name: g.name,
    isFolder: Boolean(g.folder || g.package),
    childCount: g.folder?.childCount ?? null,
    size: g.size ?? null,
    mimeType: g.file?.mimeType ?? null,
    modified: g.lastModifiedDateTime ?? null,
    modifiedBy: g.lastModifiedBy?.user?.displayName ?? null,
    created: g.createdDateTime ?? null,
    createdBy: g.createdBy?.user?.displayName ?? null,
    webUrl: g.webUrl ?? null,
    parentId: g.parentReference?.id ?? null,
    path: `${parentPath}/${g.name}`,
  };
}

// Encode each segment of a drive-relative path for root:/…: addressing.
const encPath = (path: string) => path.split("/").filter(Boolean).map(encodeURIComponent).join("/");
const itemRef = (driveId: string, itemId?: string | null, path?: string | null) =>
  itemId ? `/drives/${driveId}/items/${itemId}` : path && path !== "/" ? `/drives/${driveId}/root:/${encPath(path)}:` : `/drives/${driveId}/root`;

// ── Site + libraries ────────────────────────────────────────────────────────
const siteIds = new Map<string, string>();

async function siteId(profileId: string): Promise<string | null> {
  const { config } = await microsoftConfig();
  if (!config?.siteUrl) return null;
  const cached = siteIds.get(config.siteUrl);
  if (cached) return cached;
  const u = new URL(config.siteUrl);
  const site = await graph<{ id: string }>(profileId, `/sites/${u.hostname}:${u.pathname.replace(/\/+$/, "") || "/"}?$select=id`);
  siteIds.set(config.siteUrl, site.id);
  return site.id;
}

export async function listDrives(profileId: string): Promise<CloudDrive[]> {
  const { config } = await microsoftConfig();
  const out: CloudDrive[] = [];
  const sid = await siteId(profileId).catch((e) => {
    if (e instanceof GraphError && (e.status === 403 || e.status === 404)) return null; // no access to the site
    throw e;
  });
  if (sid) {
    const res = await graph<{ value: { id: string; name: string; webUrl?: string }[] }>(profileId, `/sites/${sid}/drives?$select=id,name,webUrl`);
    for (const d of res.value) {
      out.push({ id: d.id, name: d.name, webUrl: d.webUrl ?? null, kind: "library", isClients: d.name.toLowerCase() === (config?.clientsLibrary ?? "clients").toLowerCase() });
    }
  }
  const me = await graph<{ id: string; webUrl?: string }>(profileId, "/me/drive?$select=id,webUrl").catch(() => null);
  if (me) out.push({ id: me.id, name: "My OneDrive", webUrl: me.webUrl ?? null, kind: "onedrive", isClients: false });
  return out;
}

async function clientsDrive(profileId: string): Promise<CloudDrive> {
  const { config } = await microsoftConfig();
  if (!config?.siteUrl) throw new GraphError("Add the SharePoint site URL in Credentials → Microsoft first.", 400, "no_site");
  const d = (await listDrives(profileId)).find((x) => x.isClients);
  if (!d) throw new GraphError(`There's no "${config.clientsLibrary}" library on the SharePoint site, or you can't open it.`, 404, "no_clients_library");
  return d;
}

// ── Browse ──────────────────────────────────────────────────────────────────
async function pages(profileId: string, first: string, cap = 2000) {
  const out: GraphItem[] = [];
  let next: string | undefined = first;
  while (next && out.length < cap) {
    const res: { value: GraphItem[]; "@odata.nextLink"?: string } = await graph(profileId, next);
    out.push(...res.value);
    next = res["@odata.nextLink"];
  }
  return out;
}

export async function listChildren(profileId: string, driveId: string, itemId?: string | null, path?: string | null) {
  const ref = itemRef(driveId, itemId, path);
  const [folder, children] = await Promise.all([
    graph<GraphItem>(profileId, `${ref}?$select=${SELECT}`),
    pages(profileId, `${ref}/children?$top=200&$select=${SELECT}`),
  ]);
  const self = toItem(folder, driveId);
  const isRoot = !folder.parentReference?.path;
  return { folder: { ...self, path: isRoot ? "" : self.path }, items: children.map((c) => toItem(c, driveId)) };
}

export async function searchDrive(profileId: string, driveId: string, q: string) {
  const safe = q.replace(/'/g, "''");
  const res = await graph<{ value: GraphItem[] }>(profileId, `/drives/${driveId}/root/search(q='${encodeURIComponent(safe)}')?$top=100&$select=${SELECT}`);
  return res.value.map((g) => toItem(g, driveId));
}

// ── Change ──────────────────────────────────────────────────────────────────
export async function createFolder(profileId: string, driveId: string, parentId: string | null, name: string) {
  const clean = sanitizeName(name);
  if (!clean) throw new GraphError("Give the folder a name.", 400);
  const g = await graph<GraphItem>(profileId, `${itemRef(driveId, parentId)}/children`, {
    method: "POST",
    json: { name: clean, folder: {}, "@microsoft.graph.conflictBehavior": "rename" },
  });
  return toItem(g, driveId);
}

export async function renameItem(profileId: string, driveId: string, itemId: string, name: string) {
  const clean = sanitizeName(name);
  if (!clean) throw new GraphError("Give it a name.", 400);
  const g = await graph<GraphItem>(profileId, `/drives/${driveId}/items/${itemId}`, { method: "PATCH", json: { name: clean } });
  return toItem(g, driveId);
}

export async function moveItem(profileId: string, driveId: string, itemId: string, targetFolderId: string) {
  const g = await graph<GraphItem>(profileId, `/drives/${driveId}/items/${itemId}`, { method: "PATCH", json: { parentReference: { id: targetFolderId } } });
  return toItem(g, driveId);
}

/** Goes to the SharePoint / OneDrive recycle bin, not gone for good. */
export async function deleteItem(profileId: string, driveId: string, itemId: string) {
  await graph(profileId, `/drives/${driveId}/items/${itemId}`, { method: "DELETE" });
}

/** Returns a pre-authorised upload URL; the browser sends the bytes straight to Microsoft. */
export async function uploadSession(profileId: string, driveId: string, parentId: string | null, fileName: string) {
  const clean = sanitizeName(fileName);
  if (!clean) throw new GraphError("That file needs a name.", 400);
  const base = parentId ? `/drives/${driveId}/items/${parentId}:/${encodeURIComponent(clean)}:` : `/drives/${driveId}/root:/${encodeURIComponent(clean)}:`;
  const res = await graph<{ uploadUrl: string }>(profileId, `${base}/createUploadSession`, {
    method: "POST",
    json: { item: { "@microsoft.graph.conflictBehavior": "rename", name: clean } },
  });
  return res.uploadUrl;
}

export async function downloadUrl(profileId: string, driveId: string, itemId: string) {
  const g = await graph<{ "@microsoft.graph.downloadUrl"?: string }>(profileId, `/drives/${driveId}/items/${itemId}?$select=id,@microsoft.graph.downloadUrl`);
  const url = g["@microsoft.graph.downloadUrl"];
  if (!url) throw new GraphError("That item can't be downloaded (folders download from SharePoint).", 400);
  return url;
}

export async function previewUrl(profileId: string, driveId: string, itemId: string) {
  const res = await graph<{ getUrl?: string }>(profileId, `/drives/${driveId}/items/${itemId}/preview`, { method: "POST", json: {} });
  if (!res.getUrl) throw new GraphError("No preview for this file type.", 400);
  return res.getUrl;
}

/** A link that works for people at SIG (scope: organization), never anonymous by default. */
export async function shareLink(profileId: string, driveId: string, itemId: string, type: "view" | "edit" = "view") {
  const res = await graph<{ link?: { webUrl?: string } }>(profileId, `/drives/${driveId}/items/${itemId}/createLink`, {
    method: "POST",
    json: { type, scope: "organization" },
  });
  if (!res.link?.webUrl) throw new GraphError("Microsoft didn't return a link.", 502);
  return res.link.webUrl;
}

// SharePoint rejects these characters and leading/trailing spaces or dots.
export function sanitizeName(name: string) {
  return name.replace(/["*:<>?/\\|]/g, "-").replace(/\s+/g, " ").trim().replace(/^\.+|\.+$/g, "").slice(0, 200);
}

// ── Client folders ──────────────────────────────────────────────────────────
type ContactRow = { id: string; first_name: string | null; last_name: string | null; company: string | null; redtail_id: number | null };

const contactLabel = (c: ContactRow) => [c.last_name, c.first_name].filter(Boolean).join(", ") || c.company || "Client";
/** "Last, First – RedtailID" — the ID makes automatic matching exact. */
export const clientFolderName = (c: ContactRow) => sanitizeName(c.redtail_id ? `${contactLabel(c)} – ${c.redtail_id}` : contactLabel(c));

async function contactRow(contactId: string): Promise<ContactRow> {
  const { data, error } = await createSupabaseAdminClient()
    .from("contacts")
    .select("id, first_name, last_name, company, redtail_id")
    .eq("id", contactId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new GraphError("Contact not found.", 404);
  return data as ContactRow;
}

export async function getClientFolderLink(contactId: string): Promise<ClientFolder | null> {
  const { data, error } = await createSupabaseAdminClient()
    .from("cloud_client_folders")
    .select("contact_id, drive_id, item_id, name, web_url, path")
    .eq("contact_id", contactId)
    .maybeSingle();
  if (error) throw error;
  return data ? { contactId: data.contact_id, driveId: data.drive_id, itemId: data.item_id, name: data.name, webUrl: data.web_url, path: data.path } : null;
}

/** The linked folder and what's in it (as the signed-in person sees it). */
export async function clientFolder(profileId: string, contactId: string) {
  const link = await getClientFolderLink(contactId);
  const contact = await contactRow(contactId);
  if (!link) return { link: null, items: [], suggestedName: clientFolderName(contact) };
  try {
    const { items } = await listChildren(profileId, link.driveId, link.itemId);
    return { link, items, suggestedName: clientFolderName(contact) };
  } catch (e) {
    if (e instanceof GraphError && e.status === 404) return { link, items: [], suggestedName: clientFolderName(contact), missing: true };
    throw e;
  }
}

async function saveLink(contactId: string, item: CloudItem, actorId: string) {
  const { error } = await createSupabaseAdminClient().from("cloud_client_folders").upsert(
    { contact_id: contactId, drive_id: item.driveId, item_id: item.id, name: item.name, web_url: item.webUrl, path: item.path, linked_by: actorId, updated_at: new Date().toISOString() },
    { onConflict: "contact_id" },
  );
  if (error) throw error;
}

export async function linkClientFolder(profileId: string, contactId: string, driveId: string, itemId: string) {
  const g = await graph<GraphItem>(profileId, `/drives/${driveId}/items/${itemId}?$select=${SELECT}`);
  if (!g.folder) throw new GraphError("Pick a folder, not a file.", 400);
  const item = toItem(g, driveId);
  await saveLink(contactId, item, profileId);
  return item;
}

/** Create "Last, First – RedtailID" in the Clients library (or link it if it already exists). */
export async function createClientFolder(profileId: string, contactId: string) {
  const drive = await clientsDrive(profileId);
  const name = clientFolderName(await contactRow(contactId));
  let g: GraphItem;
  try {
    g = await graph<GraphItem>(profileId, `/drives/${drive.id}/root/children`, {
      method: "POST",
      json: { name, folder: {}, "@microsoft.graph.conflictBehavior": "fail" },
    });
  } catch (e) {
    if (!(e instanceof GraphError) || (e.status !== 409 && e.code !== "nameAlreadyExists")) throw e;
    g = await graph<GraphItem>(profileId, `/drives/${drive.id}/root:/${encodeURIComponent(name)}?$select=${SELECT}`);
  }
  const item = toItem(g, drive.id);
  await saveLink(contactId, item, profileId);
  return item;
}

export async function unlinkClientFolder(contactId: string) {
  const { error } = await createSupabaseAdminClient().from("cloud_client_folders").delete().eq("contact_id", contactId);
  if (error) throw error;
}

/** Contact names for folders shown in Cloud (so a client folder shows who it belongs to). */
export async function linkedContactsFor(itemIds: string[]) {
  if (!itemIds.length) return {} as Record<string, { contactId: string; name: string }>;
  const db = createSupabaseAdminClient();
  const { data: links } = await db.from("cloud_client_folders").select("contact_id, item_id").in("item_id", itemIds.slice(0, 1000));
  if (!links?.length) return {};
  const { data: contacts } = await db.from("contacts").select("id, first_name, last_name, company, redtail_id").in("id", links.map((l) => l.contact_id));
  const byId = new Map((contacts ?? []).map((c) => [c.id, c as ContactRow]));
  const out: Record<string, { contactId: string; name: string }> = {};
  for (const l of links) {
    const c = byId.get(l.contact_id);
    if (c) out[l.item_id] = { contactId: c.id, name: [c.first_name, c.last_name].filter(Boolean).join(" ") || c.company || "Client" };
  }
  return out;
}

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").trim();

/** Match unlinked folders in the Clients library to unlinked contacts: Redtail ID first, then "Last, First". */
export async function suggestClientLinks(profileId: string): Promise<FolderSuggestion[]> {
  const drive = await clientsDrive(profileId);
  const folders = (await pages(profileId, `/drives/${drive.id}/root/children?$top=200&$select=${SELECT}`, 5000)).filter((g) => g.folder).map((g) => toItem(g, drive.id));
  const db = createSupabaseAdminClient();
  const { data: links } = await db.from("cloud_client_folders").select("contact_id, item_id");
  const linkedItems = new Set((links ?? []).map((l) => l.item_id));
  const linkedContacts = new Set((links ?? []).map((l) => l.contact_id));
  const contacts: ContactRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("contacts").select("id, first_name, last_name, company, redtail_id").neq("status", "archived").range(from, from + 999);
    if (error) throw error;
    contacts.push(...((data ?? []) as ContactRow[]));
    if (!data || data.length < 1000) break;
  }
  const open = contacts.filter((c) => !linkedContacts.has(c.id));
  const byRedtail = new Map(open.filter((c) => c.redtail_id).map((c) => [String(c.redtail_id), c]));
  const byName = new Map<string, ContactRow[]>();
  for (const c of open) {
    const k = norm(contactLabel(c));
    byName.set(k, [...(byName.get(k) ?? []), c]);
  }
  const out: FolderSuggestion[] = [];
  for (const f of folders) {
    if (linkedItems.has(f.id)) continue;
    const idMatch = /(\d{2,})\s*$/.exec(f.name);
    const viaId = idMatch ? byRedtail.get(idMatch[1]) : undefined;
    const base = f.name.replace(/\s*[–-]\s*\d+\s*$/, "");
    const named = byName.get(norm(base));
    const c = viaId ?? (named?.length === 1 ? named[0] : undefined); // ambiguous names are left for a person
    if (c) out.push({ folder: f, contactId: c.id, contactName: [c.first_name, c.last_name].filter(Boolean).join(" ") || c.company || "Client", match: viaId ? "redtail_id" : "name" });
  }
  return out;
}

export async function applyClientLinks(profileId: string, pairs: { contactId: string; driveId: string; itemId: string }[]) {
  let linked = 0;
  for (const p of pairs.slice(0, 500)) {
    await linkClientFolder(profileId, p.contactId, p.driveId, p.itemId);
    linked++;
  }
  return linked;
}
