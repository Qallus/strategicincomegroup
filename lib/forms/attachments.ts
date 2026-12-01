import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

// Files attached to public form submissions (résumés, cover letters, application
// signatures). They hold personal information, so the bucket is PRIVATE: nothing is
// publicly readable, and the dashboard opens each file through a short-lived signed URL
// (app/api/admin/form-submissions/[id]/attachment).

export const ATTACHMENT_BUCKET = "sig-applications";
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB per file

export type AttachmentKind = "resume" | "coverLetter" | "signature";

export type Attachment = {
  kind: AttachmentKind;
  name: string;
  path: string;
  size: number;
  type: string;
};

export const ATTACHMENT_LABELS: Record<AttachmentKind, string> = {
  resume: "Résumé",
  coverLetter: "Cover letter",
  signature: "Signature",
};

const DOC_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  rtf: "application/rtf",
  odt: "application/vnd.oasis.opendocument.text",
  txt: "text/plain",
};

let bucketReady = false;

/** Creates the private bucket on first use (the migration does the same; this covers a fresh database). */
async function ensureBucket(sb: SupabaseClient) {
  if (bucketReady) return;
  const { data } = await sb.storage.getBucket(ATTACHMENT_BUCKET);
  if (!data) {
    const { error } = await sb.storage.createBucket(ATTACHMENT_BUCKET, { public: false, fileSizeLimit: MAX_ATTACHMENT_BYTES });
    if (error && !/already exists/i.test(error.message)) throw error;
  }
  bucketReady = true;
}

const extOf = (name: string) => (name.split(".").pop() || "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8);

/** Returns an error message when the file can't be accepted, otherwise null. */
export function checkAttachment(file: File, kind: AttachmentKind): string | null {
  const label = ATTACHMENT_LABELS[kind];
  if (file.size === 0) return `${label} is empty.`;
  if (file.size > MAX_ATTACHMENT_BYTES) return `${label} is larger than 10 MB.`;
  if (kind === "signature") return file.type === "image/png" ? null : "Signature must be an image.";
  return DOC_TYPES[extOf(file.name)] ? null : `${label} must be a PDF, Word, RTF, ODT or text file.`;
}

export async function uploadAttachments(sb: SupabaseClient, files: { kind: AttachmentKind; file: File }[]): Promise<Attachment[]> {
  if (!files.length) return [];
  await ensureBucket(sb);
  const folder = `${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}`;
  const out: Attachment[] = [];
  try {
    for (const { kind, file } of files) {
      const ext = kind === "signature" ? "png" : extOf(file.name);
      const type = kind === "signature" ? "image/png" : DOC_TYPES[ext];
      const path = `${folder}/${kind}.${ext}`;
      const { error } = await sb.storage.from(ATTACHMENT_BUCKET).upload(path, Buffer.from(await file.arrayBuffer()), { contentType: type, upsert: false });
      if (error) throw error;
      out.push({ kind, name: file.name.slice(0, 200) || `${kind}.${ext}`, path, size: file.size, type });
    }
  } catch (error) {
    await removeAttachments(sb, out);
    throw error;
  }
  return out;
}

export async function removeAttachments(sb: SupabaseClient, attachments: Attachment[]) {
  if (!attachments.length) return;
  await sb.storage.from(ATTACHMENT_BUCKET).remove(attachments.map((a) => a.path)).catch(() => undefined);
}
