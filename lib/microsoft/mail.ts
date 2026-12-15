import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { GraphError, graph, graphResponse, isGraphUrl } from "@/lib/microsoft/graph";

// Outlook mail through each staff member's own mailbox (delegated Microsoft Graph).
// Mail is read from and sent through Microsoft 365, so it stays in their Outlook and in SIG's
// Microsoft 365 retention/archiving. The dashboard stores none of it.

export const FOLDERS = { inbox: "Inbox", sentitems: "Sent", drafts: "Drafts", archive: "Archive", deleteditems: "Deleted" } as const;
export type Folder = keyof typeof FOLDERS;
export const isFolder = (v: unknown): v is Folder => typeof v === "string" && v in FOLDERS;

type Addr = { emailAddress?: { name?: string; address?: string } };
type GraphMessage = {
  id: string;
  subject?: string | null;
  from?: Addr | null;
  toRecipients?: Addr[];
  ccRecipients?: Addr[];
  receivedDateTime?: string;
  sentDateTime?: string;
  bodyPreview?: string;
  isRead?: boolean;
  isDraft?: boolean;
  hasAttachments?: boolean;
  importance?: string;
  conversationId?: string;
  webLink?: string;
  body?: { contentType?: string; content?: string };
};

export type MailPerson = { name: string | null; email: string | null };
export type MailSummary = {
  id: string;
  subject: string;
  from: MailPerson;
  to: MailPerson[];
  date: string | null;
  preview: string;
  isRead: boolean;
  hasAttachments: boolean;
  important: boolean;
  webLink: string | null;
};
export type MailMessage = MailSummary & {
  cc: MailPerson[];
  html: string;
  attachments: { id: string; name: string; size: number; contentType: string | null }[];
};

const person = (a?: Addr | null): MailPerson => ({ name: a?.emailAddress?.name ?? null, email: a?.emailAddress?.address?.toLowerCase() ?? null });
const LIST_FIELDS = "id,subject,from,toRecipients,receivedDateTime,sentDateTime,bodyPreview,isRead,isDraft,hasAttachments,importance,webLink";

function summary(m: GraphMessage): MailSummary {
  return {
    id: m.id,
    subject: m.subject?.trim() || "(no subject)",
    from: person(m.from),
    to: (m.toRecipients ?? []).map(person),
    date: m.receivedDateTime ?? m.sentDateTime ?? null,
    preview: (m.bodyPreview ?? "").slice(0, 240),
    isRead: m.isRead !== false,
    hasAttachments: Boolean(m.hasAttachments),
    important: m.importance === "high",
    webLink: m.webLink ?? null,
  };
}

const id = (v: string) => {
  if (!/^[A-Za-z0-9_\-=+/]{10,400}$/.test(v)) throw new GraphError("That message id isn't valid.", 400);
  return encodeURIComponent(v);
};

/** One page of a folder (newest first), or search results across the mailbox. */
export async function listMessages(profileId: string, opts: { folder: Folder; search?: string | null; next?: string | null }) {
  let path: string;
  if (opts.next) {
    // Paging links come back from the browser: only ever follow Graph's own mailbox links.
    if (!isGraphUrl(opts.next) || !new URL(opts.next).pathname.startsWith("/v1.0/me/")) throw new GraphError("Invalid page link.", 400);
    path = opts.next;
  } else if (opts.search?.trim()) {
    const q = opts.search.trim().replace(/"/g, "").slice(0, 200);
    path = `/me/mailFolders/${opts.folder}/messages?${new URLSearchParams({ $search: `"${q}"`, $select: LIST_FIELDS, $top: "25" })}`;
  } else {
    const order = opts.folder === "sentitems" || opts.folder === "drafts" ? "sentDateTime desc" : "receivedDateTime desc";
    path = `/me/mailFolders/${opts.folder}/messages?${new URLSearchParams({ $select: LIST_FIELDS, $top: "25", $orderby: order })}`;
  }
  const res = await graph<{ value?: GraphMessage[]; "@odata.nextLink"?: string }>(profileId, path);
  const items = (res.value ?? []).map(summary);
  return { items, next: res["@odata.nextLink"] ?? null, contacts: await contactsFor(items) };
}

/** Which senders/recipients are SIG contacts, so the list can link to them. */
async function contactsFor(items: MailSummary[]) {
  const emails = Array.from(new Set(items.flatMap((m) => [m.from.email, ...m.to.map((t) => t.email)]).filter(Boolean) as string[]));
  if (!emails.length) return {} as Record<string, { id: string; name: string }>;
  const { data } = await createSupabaseAdminClient().from("contacts").select("id, first_name, last_name, email").in("email", emails).limit(200);
  const out: Record<string, { id: string; name: string }> = {};
  for (const c of data ?? []) {
    if (c.email) out[String(c.email).toLowerCase()] = { id: String(c.id), name: [c.first_name, c.last_name].filter(Boolean).join(" ") };
  }
  return out;
}

export async function getMessage(profileId: string, messageId: string): Promise<MailMessage> {
  const m = await graph<GraphMessage>(profileId, `/me/messages/${id(messageId)}?$select=${LIST_FIELDS},ccRecipients,body`, {
    headers: { Prefer: 'outlook.body-content-type="html"' },
  });
  const att = m.hasAttachments
    ? await graph<{ value?: { id: string; name?: string; size?: number; contentType?: string; isInline?: boolean }[] }>(
        profileId,
        `/me/messages/${id(messageId)}/attachments?$select=id,name,size,contentType,isInline`,
      ).catch(() => ({ value: [] }))
    : { value: [] };
  return {
    ...summary(m),
    cc: (m.ccRecipients ?? []).map(person),
    html: m.body?.content ?? "",
    attachments: (att.value ?? []).filter((a) => !a.isInline).map((a) => ({ id: a.id, name: a.name ?? "attachment", size: a.size ?? 0, contentType: a.contentType ?? null })),
  };
}

export async function setRead(profileId: string, messageId: string, isRead: boolean) {
  await graph(profileId, `/me/messages/${id(messageId)}`, { method: "PATCH", json: { isRead } });
}

export async function attachment(profileId: string, messageId: string, attachmentId: string) {
  const meta = await graph<{ name?: string; contentType?: string; "@odata.type"?: string }>(
    profileId,
    `/me/messages/${id(messageId)}/attachments/${id(attachmentId)}?$select=name,contentType`,
  );
  if (meta["@odata.type"] && meta["@odata.type"] !== "#microsoft.graph.fileAttachment") {
    throw new GraphError("Open this attachment in Outlook.", 400);
  }
  const res = await graphResponse(profileId, `/me/messages/${id(messageId)}/attachments/${id(attachmentId)}/$value`);
  if (!res.ok) throw new GraphError("Couldn't download that attachment.", res.status);
  return { res, name: meta.name ?? "attachment", contentType: meta.contentType || "application/octet-stream" };
}

// ── Sending ─────────────────────────────────────────────────────────────────
const EMAIL = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/;

export function parseRecipients(raw: unknown, what: string, required: boolean) {
  const list = (Array.isArray(raw) ? raw : String(raw ?? "").split(/[,;\s]+/))
    .map((s) => String(s).trim().toLowerCase())
    .filter(Boolean);
  const bad = list.filter((e) => !EMAIL.test(e));
  if (bad.length) throw new GraphError(`${what}: "${bad[0]}" isn't an email address.`, 400);
  if (required && !list.length) throw new GraphError(`${what} needs at least one address.`, 400);
  if (list.length > 50) throw new GraphError(`${what}: 50 addresses at most.`, 400);
  return Array.from(new Set(list)).map((address) => ({ emailAddress: { address } }));
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
/** What staff type is plain text; send it as simple HTML so line breaks survive. */
export const textToHtml = (text: string) =>
  `<div style="font-family:Calibri,Arial,sans-serif;font-size:11pt">${escape(text).replace(/\r?\n/g, "<br>")}</div>`;

export async function sendMail(profileId: string, input: { to: unknown; cc?: unknown; subject: unknown; text: unknown }) {
  const subject = String(input.subject ?? "").trim().slice(0, 255);
  const text = String(input.text ?? "");
  if (!subject) throw new GraphError("Add a subject.", 400);
  if (!text.trim()) throw new GraphError("Write a message.", 400);
  await graph(profileId, "/me/sendMail", {
    method: "POST",
    json: {
      message: {
        subject,
        body: { contentType: "HTML", content: textToHtml(text) },
        toRecipients: parseRecipients(input.to, "To", true),
        ccRecipients: parseRecipients(input.cc, "Cc", false),
      },
      saveToSentItems: true,
    },
  });
}

/** Reply, reply all or forward, keeping the thread in Outlook. */
export async function respond(profileId: string, messageId: string, input: { mode: unknown; text: unknown; to?: unknown }) {
  const mode = input.mode === "replyAll" ? "replyAll" : input.mode === "forward" ? "forward" : "reply";
  const text = String(input.text ?? "");
  if (!text.trim() && mode !== "forward") throw new GraphError("Write a message.", 400);
  const json: Record<string, unknown> = { comment: textToHtml(text) };
  if (mode === "forward") json.toRecipients = parseRecipients(input.to, "To", true);
  await graph(profileId, `/me/messages/${id(messageId)}/${mode}`, { method: "POST", json });
}
