import { errorMessage } from "@/lib/errors";
import { after, NextResponse } from "next/server";
import { requireParticipantManager } from "@/lib/user-management/auth";
import { connectionStatus, disconnect, GraphError } from "@/lib/microsoft/graph";
import { loadAccount } from "@/lib/client/admin";
import { tellClient } from "@/lib/client/notices";
import { staffUpload } from "@/lib/client/documents";
import { MAX_FILE } from "@/lib/client/files";
import {
  applyClientLinks, clientFolder, createClientFolder, createFolder, deleteItem, downloadUrl, linkClientFolder, linkedContactsFor,
  listChildren, listDrives, moveItem, previewUrl, renameItem, searchDrive, shareLink, suggestClientLinks,
  unlinkClientFolder, uploadSession,
} from "@/lib/cloud/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Dashboard → Cloud. Every call runs as the signed-in staff member's own Microsoft 365
 * account, so it can only reach what Microsoft 365 already lets them see.
 *   GET ?action=status
 *   GET ?action=drives
 *   GET ?action=children&drive=&item=|&path=      a folder and what's in it (+ linked clients)
 *   GET ?action=search&drive=&q=
 *   GET ?action=client_folder&contact=
 *   GET ?action=suggest                           unlinked Clients folders matched to contacts
 *   POST { action, … }                            folder · rename · move · delete · upload_session · preview ·
 *                                                 share · link · unlink · create_client_folder · apply_links · disconnect
 */
async function staff(request: Request, actionToken?: string | null) {
  try {
    return { actor: await requireParticipantManager(request, actionToken) };
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Not allowed.";
    return { res: NextResponse.json({ error: msg }, { status: /authentication|sign in/i.test(msg) ? 401 : 403 }) };
  }
}

const fail = (e: unknown) => {
  const status = e instanceof GraphError ? (e.status >= 400 && e.status < 600 ? e.status : 502) : 500;
  return NextResponse.json({ error: errorMessage(e), code: e instanceof GraphError ? e.code ?? null : null }, { status });
};
const need = (v: unknown, what: string) => {
  if (typeof v !== "string" || !v.trim()) throw new GraphError(`${what} is required.`, 400);
  return v.trim();
};

export async function GET(request: Request) {
  const s = await staff(request);
  if (s.res) return s.res;
  const me = s.actor.id;
  const q = new URL(request.url).searchParams;
  try {
    switch (q.get("action")) {
      case "status":
        return NextResponse.json(await connectionStatus(me));
      case "drives":
        return NextResponse.json({ drives: await listDrives(me) });
      case "children": {
        const out = await listChildren(me, need(q.get("drive"), "drive"), q.get("item"), q.get("path"));
        const clients = await linkedContactsFor(out.items.filter((i) => i.isFolder).map((i) => i.id));
        return NextResponse.json({ ...out, clients });
      }
      case "search": {
        const items = await searchDrive(me, need(q.get("drive"), "drive"), need(q.get("q"), "q"));
        return NextResponse.json({ items });
      }
      case "client_folder":
        return NextResponse.json(await clientFolder(me, need(q.get("contact"), "contact")));
      case "suggest":
        return NextResponse.json({ suggestions: await suggestClientLinks(me) });
      default:
        return NextResponse.json({ error: "Unknown action." }, { status: 400 });
    }
  } catch (e) {
    return fail(e);
  }
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const s = await staff(request, typeof body.actionToken === "string" ? body.actionToken : null);
  if (s.res) return s.res;
  const me = s.actor.id;
  const drive = () => need(body.drive, "drive");
  const item = () => need(body.item, "item");
  try {
    switch (body.action) {
      case "folder":
        return NextResponse.json({ item: await createFolder(me, drive(), typeof body.parent === "string" ? body.parent : null, need(body.name, "name")) });
      case "rename":
        return NextResponse.json({ item: await renameItem(me, drive(), item(), need(body.name, "name")) });
      case "move":
        return NextResponse.json({ item: await moveItem(me, drive(), item(), need(body.target, "target folder")) });
      case "delete":
        await deleteItem(me, drive(), item());
        return NextResponse.json({ ok: true });
      case "upload_session":
        return NextResponse.json({ uploadUrl: await uploadSession(me, drive(), typeof body.parent === "string" ? body.parent : null, need(body.name, "name")) });
      case "preview":
        return NextResponse.json({ url: await previewUrl(me, drive(), item()) });
      case "share":
        return NextResponse.json({ url: await shareLink(me, drive(), item(), body.type === "edit" ? "edit" : "view") });
      case "share_client": {
        // A copy goes into that client's private vault. staffUpload checks this person may see the client.
        const res = await fetch(await downloadUrl(me, drive(), item()));
        if (!res.ok) throw new GraphError("Couldn't read that file.", 502);
        if (Number(res.headers.get("content-length") ?? 0) > MAX_FILE) throw new GraphError("That file is over 25 MB.", 400);
        await staffUpload(s.actor, need(body.account, "client"), { bytes: new Uint8Array(await res.arrayBuffer()), name: need(body.name, "name"), title: "", category: need(body.category, "category"), source: "cloud" });
        const { contact_id } = await loadAccount(need(body.account, "client"));
        after(() => tellClient(contact_id, "document"));
        return NextResponse.json({ ok: true });
      }
      case "link":
        return NextResponse.json({ item: await linkClientFolder(me, need(body.contact, "contact"), drive(), item()) });
      case "unlink":
        await unlinkClientFolder(need(body.contact, "contact"));
        return NextResponse.json({ ok: true });
      case "create_client_folder":
        return NextResponse.json({ item: await createClientFolder(me, need(body.contact, "contact")) });
      case "apply_links": {
        const pairs = Array.isArray(body.pairs) ? (body.pairs as { contactId: string; driveId: string; itemId: string }[]) : [];
        return NextResponse.json({ linked: await applyClientLinks(me, pairs) });
      }
      case "disconnect":
        await disconnect(me);
        return NextResponse.json({ ok: true });
      default:
        return NextResponse.json({ error: "Unknown action." }, { status: 400 });
    }
  } catch (e) {
    return fail(e);
  }
}
