import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/server";
import { ATTACHMENT_BUCKET, type Attachment } from "@/lib/forms/attachments";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { isStaffRole } from "@/lib/rbac/roles";

export const dynamic = "force-dynamic";

// Opens one file attached to a form submission (?i=<index>, &download=1 to save it).
// Staff only — the same rule as the Form Submissions page. Redirects to a signed URL
// that expires after 60 seconds, so links copied out of the dashboard stop working.
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const profile = await getCurrentProfile();
  if (!profile) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  if (profile.status !== "active" || !isStaffRole(profile.role)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });

  const { id } = await context.params;
  const url = new URL(request.url);
  const index = Number(url.searchParams.get("i"));

  const sb = createSupabaseAdminClient();
  const { data, error } = await sb.from("form_submissions").select("payload").eq("id", id).is("deleted_at", null).maybeSingle();
  if (error || !data) return NextResponse.json({ error: "Submission not found." }, { status: 404 });

  const attachments = ((data.payload as { attachments?: Attachment[] } | null)?.attachments ?? []) as Attachment[];
  const file = Number.isInteger(index) ? attachments[index] : undefined;
  if (!file) return NextResponse.json({ error: "Attachment not found." }, { status: 404 });

  const { data: signed, error: signErr } = await sb.storage
    .from(ATTACHMENT_BUCKET)
    .createSignedUrl(file.path, 60, url.searchParams.get("download") ? { download: file.name } : undefined);
  if (signErr || !signed) return NextResponse.json({ error: "Couldn't open the file." }, { status: 500 });

  return NextResponse.redirect(signed.signedUrl, { headers: { "Cache-Control": "no-store" } });
}
