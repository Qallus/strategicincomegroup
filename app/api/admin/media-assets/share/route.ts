import { NextResponse } from "next/server";
import { refusePreview } from "@/lib/auth/look-only";
import { findOrCreateConversation, sendMessage } from "@/lib/direct-messages/data";
import { STAFF_ROLES } from "@/lib/rbac/roles";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { requireContentManager } from "@/lib/user-management/auth";

export const dynamic = "force-dynamic";

// Media Studio → Share: send one or more media files to SIG staff as a dashboard message
// (which also alerts them by email/text per their message settings).
// Staff only: drafts are internal, so clients can never be picked here.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const name = (p: { first_name?: string | null; last_name?: string | null; email?: string | null }) =>
  `${p.first_name ?? ""} ${p.last_name ?? ""}`.trim() || p.email || "Staff member";

function fail(error: unknown, fallback: string) {
  const message = error instanceof Error ? error.message : fallback;
  const status = /Authentication required/.test(message) ? 401 : /permission|profile required/i.test(message) ? 403 : 400;
  return NextResponse.json({ error: message }, { status });
}

/** Who can receive a share: active SIG staff, except yourself. */
export async function GET(request: Request) {
  try {
    const me = await requireContentManager(request);
    const { data, error } = await createSupabaseAdminClient()
      .from("profiles")
      .select("id, first_name, last_name, email, role")
      .eq("status", "active")
      .in("role", [...STAFF_ROLES])
      .neq("id", me.id);
    if (error) throw new Error(error.message);
    const people = (data ?? []).map((p) => ({ id: p.id as string, name: name(p), email: (p.email as string) ?? "" })).sort((a, b) => a.name.localeCompare(b.name));
    return NextResponse.json({ ok: true, people });
  } catch (error) {
    return fail(error, "Couldn't load your team.");
  }
}

export async function POST(request: Request) {
  const refused = await refusePreview();
  if (refused) return refused;
  try {
    const body = await request.json();
    const me = await requireContentManager(request, body.actionToken);
    const assetIds: string[] = Array.isArray(body.assetIds) ? body.assetIds.filter((x: unknown) => typeof x === "string" && UUID.test(x)).slice(0, 50) : [];
    const recipientIds: string[] = Array.isArray(body.recipientIds) ? body.recipientIds.filter((x: unknown) => typeof x === "string" && UUID.test(x)).slice(0, 25) : [];
    const note = typeof body.note === "string" ? body.note.trim().slice(0, 1000) : "";
    if (!assetIds.length) throw new Error("Choose at least one file to share.");
    if (!recipientIds.length) throw new Error("Choose who to share with.");

    const sb = createSupabaseAdminClient();
    const [{ data: assets, error: aErr }, { data: people, error: pErr }] = await Promise.all([
      sb.from("media_assets").select("id, title, file_url, embed_url, asset_type, duration_seconds").in("id", assetIds).neq("status", "deleted"),
      sb.from("profiles").select("id, first_name, last_name, email").in("id", recipientIds).eq("status", "active").in("role", [...STAFF_ROLES]),
    ]);
    if (aErr) throw new Error(aErr.message);
    if (pErr) throw new Error(pErr.message);
    const files = (assets ?? []).filter((a) => a.file_url || a.embed_url);
    if (!files.length) throw new Error("Those files have no link to share.");
    const to = (people ?? []).filter((p) => p.id !== me.id);
    if (!to.length) throw new Error("Only active SIG staff can receive shared media.");

    const len = (s: number | null) => (s ? ` (${s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : `${s}s`})` : "");
    const what = files.length === 1 ? `a ${files[0].asset_type === "document" ? "file" : files[0].asset_type}` : `${files.length} ${files.every((f) => f.asset_type === "video") ? "videos" : "files"}`;
    const lines = [
      `${name(me)} shared ${what} with you:`,
      ...(note ? ["", note] : []),
      "",
      ...files.map((f) => `• ${f.title}${len(f.duration_seconds as number | null)}\n  ${f.file_url || f.embed_url}`),
      "",
      "All shared media: /dashboard/media-studio",
    ];
    const message = lines.join("\n");

    const sent: string[] = [];
    const failed: string[] = [];
    for (const p of to) {
      try {
        const conversationId = await findOrCreateConversation(me.id, p.id);
        await sendMessage(me.id, conversationId, { body: message });
        sent.push(name(p));
      } catch (e) {
        console.error("[media share] message failed", p.id, e instanceof Error ? e.message : e);
        failed.push(name(p));
      }
    }
    if (!sent.length) throw new Error("The message couldn't be sent. Please try again.");
    return NextResponse.json({ ok: true, sent, failed, files: files.length });
  } catch (error) {
    return fail(error, "Share failed.");
  }
}
