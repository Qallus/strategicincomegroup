import { NextResponse } from "next/server";
import { refusePreview } from "@/lib/auth/look-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { formTypeLabel } from "@/lib/forms/types";
import { insertWithAttribution, sanitizeAttribution } from "@/lib/analytics/attribution";
import { MAX_ATTACHMENT_BYTES, checkAttachment, removeAttachments, uploadAttachments, type Attachment, type AttachmentKind } from "@/lib/forms/attachments";

// Public website forms: contact, newsletter sign-up and career interest.
// Submissions land in form_submissions for the dashboard's Form Submissions inbox.

const FORM_TYPES = new Set(["contact", "newsletter", "new_client", "client_service", "church_403b", "investment_committee", "career_interest"]);
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const clip = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

const FILE_KINDS: AttachmentKind[] = ["resume", "coverLetter", "signature"];

// Anyone can post here, so never hold more than a full application: three files plus the answers.
const MAX_FORM = MAX_ATTACHMENT_BYTES * 3 + 1_000_000;
const MAX_JSON = 1_000_000;

/** The body as a Response that can be parsed, or null when it is over the limit. Counts bytes as they arrive. */
async function readBody(request: Request, limit: number): Promise<Response | null> {
  if (Number(request.headers.get("content-length") ?? 0) > limit) return null;
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  const reader = request.body?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value as Uint8Array<ArrayBuffer>);
  }
  return new Response(new Blob(chunks), { headers: { "content-type": request.headers.get("content-type") ?? "" } });
}

export async function POST(request: Request) {
  const refused = await refusePreview({ open: true });
  if (refused) return refused;
  // JSON, or multipart when files are attached: the fields as JSON in "data", plus the
  // optional files "resume", "coverLetter" and "signature" (careers forms only).
  let body: Record<string, unknown>;
  const files: { kind: AttachmentKind; file: File }[] = [];
  try {
    const multipart = (request.headers.get("content-type") ?? "").includes("multipart/form-data");
    const sent = await readBody(request, multipart ? MAX_FORM : MAX_JSON);
    if (!sent) return NextResponse.json({ error: multipart ? "Your files are too large. Each one can be up to 10 MB." : "That message is too long." }, { status: 413 });
    if (multipart) {
      const fd = await sent.formData();
      body = JSON.parse(String(fd.get("data") ?? "{}"));
      for (const kind of FILE_KINDS) {
        const f = fd.get(kind);
        if (f instanceof File && f.size > 0) files.push({ kind, file: f });
      }
    } else {
      body = await sent.json();
    }
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  // Honeypot: real visitors never see or fill this field.
  if (clip(body.company_website, 200)) return NextResponse.json({ ok: true });

  const formType = clip(body.formType, 40);
  if (!FORM_TYPES.has(formType)) return NextResponse.json({ error: "Unknown form." }, { status: 400 });

  if (files.length && formType !== "career_interest") return NextResponse.json({ error: "Attachments aren't accepted on this form." }, { status: 400 });
  for (const { kind, file } of files) {
    const problem = checkAttachment(file, kind);
    if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  }

  const email = clip(body.email, 254).toLowerCase();
  if (!EMAIL.test(email)) return NextResponse.json({ error: "Please enter a valid email address." }, { status: 400 });

  const payload = {
    firstName: clip(body.firstName, 80),
    lastName: clip(body.lastName, 80),
    email,
    phone: clip(body.phone, 40),
    office: clip(body.office, 80),
    topic: clip(body.topic, 120),
    message: clip(body.message, 5000),
    consent: body.consent === true,
    // Option-specific answers from the contact page (planner, request type, church size, position…).
    // Career applications carry many long, open-ended answers, so they get more room.
    details: Object.fromEntries(
      Object.entries(typeof body.details === "object" && body.details ? (body.details as Record<string, unknown>) : {})
        .slice(0, formType === "career_interest" ? 40 : 20)
        .map(([k, v]) => [clip(k, 40), clip(v, formType === "career_interest" ? 5000 : 500)]),
    ),
    attachments: [] as Attachment[],
  };
  // The full job application (job pages) asks for more than the contact page does.
  const isApplication = formType === "career_interest" && body.application === true;

  if (formType === "newsletter" && !payload.consent) {
    return NextResponse.json({ error: "Please check the consent box to subscribe." }, { status: 400 });
  }
  if (formType === "contact" && (!payload.firstName || !payload.message)) {
    return NextResponse.json({ error: "Please include your name and a message." }, { status: 400 });
  }
  if (formType !== "newsletter" && formType !== "contact" && !payload.firstName) {
    return NextResponse.json({ error: "Please include your name." }, { status: 400 });
  }
  if ((formType === "client_service" || formType === "career_interest" || formType === "investment_committee") && !payload.message) {
    return NextResponse.json({ error: "Please add a few details in the message." }, { status: 400 });
  }

  if (isApplication) {
    const d = payload.details;
    if (!payload.lastName || !payload.phone) return NextResponse.json({ error: "Please include your full name and phone number." }, { status: 400 });
    if (!files.some((f) => f.kind === "resume")) return NextResponse.json({ error: "Please attach your résumé." }, { status: 400 });
    if (!files.some((f) => f.kind === "signature")) return NextResponse.json({ error: "Please sign the application." }, { status: 400 });
    if (d.agreePrivacy !== "Yes" || d.agreeTerms !== "Yes") return NextResponse.json({ error: "Please agree to the Privacy Policy and Terms of Service." }, { status: 400 });
  }

  const supabase = createSupabaseAdminClient();
  try {
    payload.attachments = await uploadAttachments(supabase, files);
  } catch (error) {
    console.error("[public forms] attachment upload failed", error);
    return NextResponse.json({ error: "We couldn't upload your files just now. Please try again, or call (480) 466-7070." }, { status: 500 });
  }

  try {
    // First/last touch from the site's cookieless attribution (lib/analytics/attribution.ts).
    const attribution = sanitizeAttribution(body.attribution);
    const row = {
      form_type: formType,
      email,
      subject: `${formTypeLabel(formType)}${payload.firstName ? ` — ${[payload.firstName, payload.lastName].filter(Boolean).join(" ")}` : ""}`.slice(0, 200),
      message: payload.message || null,
      phone: payload.phone || null,
      source: clip(body.source, 200) || "website",
      payload,
      metadata: {
        user_agent: request.headers.get("user-agent"),
        ip: request.headers.get("x-forwarded-for") ?? request.headers.get("x-real-ip"),
        consent_text: formType === "newsletter" ? clip(body.consentText, 1000) : undefined,
      },
    };
    const { error } = await insertWithAttribution(attribution, (extra) => supabase.from("form_submissions").insert({ ...row, ...extra }));
    if (error) throw error;
  } catch (error) {
    console.error("[public forms] insert failed", error);
    await removeAttachments(supabase, payload.attachments);
    return NextResponse.json({ error: "We couldn't send that just now. Please call (480) 466-7070." }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
