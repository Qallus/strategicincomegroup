import { after, NextResponse } from "next/server";
import { refusePreview } from "@/lib/auth/look-only";
import { errorMessage } from "@/lib/errors";
import { notReady, setShare, staffBytes, staffDocs, staffOpen, staffUpload } from "@/lib/client/documents";
import { loadAccount } from "@/lib/client/admin";
import { tellClient } from "@/lib/client/notices";
import { logClientEvent } from "@/lib/client/access";
import { MAX_FILE } from "@/lib/client/files";
import { saveTask, setTask, staffTasks } from "@/lib/client/tasks";
import { getClientFolderLink, uploadSession } from "@/lib/cloud/server";
import { requireParticipantManager } from "@/lib/user-management/auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const noStore = { headers: { "cache-control": "no-store" } };

// One client's files and to-dos. lib/client/* checks that this staff member may see the client.
const denied = (e: unknown) => {
  const msg = errorMessage(e);
  return NextResponse.json({ error: msg }, { status: /authentication/i.test(msg) ? 401 : 403 });
};
const fail = (e: unknown) => NextResponse.json({ error: notReady(e) ? "Not set up yet. Run the Phase 4 SQL file in Supabase first." : errorMessage(e) }, { status: 400 });

export async function GET(request: Request) {
  let me;
  try { me = await requireParticipantManager(request); } catch (e) { return denied(e); }
  const id = new URL(request.url).searchParams.get("id") ?? "";
  try {
    const [docs, tasks] = await Promise.all([staffDocs(me, id), staffTasks(me, id)]);
    return NextResponse.json({ ...docs, tasks }, noStore);
  } catch (e) {
    return fail(e);
  }
}

export async function POST(request: Request) {
  const refused = await refusePreview();
  if (refused) return refused;
  let me;
  try { me = await requireParticipantManager(request); } catch (e) { return denied(e); }
  try {
    if (request.headers.get("content-type")?.startsWith("multipart/form-data")) {
      if (Number(request.headers.get("content-length") ?? 0) > MAX_FILE + 1_000_000) throw new Error("That file is over 25 MB.");
      const form = await request.formData();
      const file = form.get("file");
      if (!(file instanceof File)) throw new Error("Please choose a file.");
      await staffUpload(me, String(form.get("id") ?? ""), { bytes: new Uint8Array(await file.arrayBuffer()), name: file.name, title: String(form.get("title") ?? ""), category: String(form.get("category") ?? "") });
      const { contact_id } = await loadAccount(String(form.get("id") ?? ""));
      after(() => tellClient(contact_id, "document"));
      return NextResponse.json({ ok: true });
    }
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const s = (k: string) => (typeof b[k] === "string" ? (b[k] as string) : "");
    switch (b.action) {
      case "open": return NextResponse.json({ url: await staffOpen(me, s("id"), s("docId")) }, noStore);
      case "share": await setShare(me, s("id"), s("docId"), s("contactId"), b.on === true); if (b.on === true) after(() => tellClient(s("contactId"), "document")); break;
      case "task_add": {
        await saveTask(me, s("id"), { title: s("title"), details: s("details"), due: s("due"), wantsFile: b.wantsFile === true });
        const { contact_id } = await loadAccount(s("id"));
        after(() => tellClient(contact_id, "task"));
        break;
      }
      case "task_set": await setTask(me, s("id"), s("taskId"), s("status")); break;
      case "to_cloud": {
        // Copies the file into the client's own linked folder, as this staff member's Microsoft account.
        const { contactId, d, bytes } = await staffBytes(me, s("id"), s("docId"));
        const folder = await getClientFolderLink(contactId);
        if (!folder) throw new Error("This client has no linked SharePoint folder yet. Link one in Cloud first.");
        const url = await uploadSession(me.id, folder.driveId, folder.itemId, d.file_name);
        await logClientEvent({ contactId, actorId: me.id, actorType: "staff", action: "document_to_cloud", details: { document_id: d.id, title: d.title } });
        const put = await fetch(url, { method: "PUT", headers: { "content-length": String(bytes.length), "content-range": `bytes 0-${bytes.length - 1}/${bytes.length}` }, body: bytes });
        if (!put.ok) throw new Error("SharePoint didn't take the file. Please try again.");
        break;
      }
      default: throw new Error("Unknown action.");
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
