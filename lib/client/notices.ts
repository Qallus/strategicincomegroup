import "server-only";
import { appUrl, emailShell } from "@/lib/booking/notify";
import { sendSmtpEmail } from "@/lib/email/smtp";
import { CONTACT } from "@/lib/public-site/site-data";
import { sendPushToUser } from "@/lib/push/web-push";
import type { ClientIdentity } from "./access";
import { db, ok } from "./admin";
import { notReady } from "./documents";
import type { ClientNotice } from "./types";

// Alerts for clients: the bell, an email and their devices. They never say what a message,
// file or to-do is about, because email and lock screens aren't private.

const KINDS = {
  message: { title: "You have a new message from SIG", href: "/client/messages" },
  document: { title: "SIG shared a file with you", href: "/client/documents" },
  task: { title: "SIG has a new to-do for you", href: "/client/tasks" },
  profile: { title: "SIG answered your change request", href: "/client/profile" },
} as const;
export type NoticeKind = keyof typeof KINDS;
const EMAIL_GAP = 10 * 60_000;

/** Never throws: an alert must not undo the thing it's about. */
export async function tellClient(contactId: string, kind: NoticeKind) {
  try {
    const [a, set] = await Promise.all([
      db().from("client_accounts").select("profile_id,status,is_test").eq("contact_id", contactId).maybeSingle().then(ok),
      db().from("client_portal_settings").select("enabled").maybeSingle().then(ok),
    ]);
    if (!a?.profile_id || a.status !== "active" || (!set?.enabled && !a.is_test)) return;
    const k = KINDS[kind];
    const since = new Date(Date.now() - EMAIL_GAP).toISOString();
    const [row, recent, prefs, c] = await Promise.all([
      db().from("client_notifications").insert({ contact_id: contactId, type: kind, title: k.title, href: k.href }).select("id").single().then(ok),
      db().from("client_notifications").select("id", { count: "exact", head: true }).eq("contact_id", contactId).eq("type", kind).gte("emailed_at", since),
      db().from("client_alert_prefs").select("email").eq("contact_id", contactId).maybeSingle().then(ok),
      db().from("contacts").select("first_name,email").eq("id", contactId).single().then(ok),
    ]);
    await sendPushToUser(a.profile_id, { title: "Strategic Income Group", body: k.title, url: k.href, tag: `client-${kind}` }).catch(() => 0);
    if (recent.count || prefs?.email === false || !c?.email) return;
    const link = `${appUrl()}${k.href}`;
    const res = await sendSmtpEmail({
      to: c.email, subject: k.title,
      html: emailShell({ preheader: k.title, heading: k.title, intro: `Hi ${c.first_name || "there"}, please sign in to your SIG portal to see it.`, rows: [], cta: { label: "Open my portal", href: link }, footer: `Please don't reply with account numbers or tax forms. Questions? Call ${CONTACT.phone}. You can turn these emails off in your portal settings.` }),
      text: `${k.title}. Sign in to see it: ${link}\nQuestions? Call ${CONTACT.phone}.`,
    });
    if (res.ok) await db().from("client_notifications").update({ emailed_at: new Date().toISOString() }).eq("id", row!.id);
  } catch (e) {
    if (!notReady(e)) console.error("[client alerts]", e instanceof Error ? e.message : e);
  }
}

export async function clientNotices(contactId: string): Promise<ClientNotice[] | null> {
  const { data, error } = await db().from("client_notifications").select("id,title,href,read_at,created_at").eq("contact_id", contactId).order("created_at", { ascending: false }).limit(100);
  if (error) {
    if (notReady(error)) return null;
    throw error;
  }
  return (data ?? []).map((n) => ({ id: n.id, title: n.title, href: n.href, read: Boolean(n.read_at), at: n.created_at }));
}

export async function unreadNotices(contactId: string) {
  const { count, error } = await db().from("client_notifications").select("id", { count: "exact", head: true }).eq("contact_id", contactId).is("read_at", null);
  if (error && !notReady(error)) throw error;
  return count ?? 0;
}

export async function readNotices(me: ClientIdentity, kind?: NoticeKind) {
  let q = db().from("client_notifications").update({ read_at: new Date().toISOString() }).eq("contact_id", me.contactId).is("read_at", null);
  if (kind) q = q.eq("type", kind);
  ok(await q);
}

export async function emailAlertsOn(contactId: string) {
  const { data, error } = await db().from("client_alert_prefs").select("email").eq("contact_id", contactId).maybeSingle();
  if (error && !notReady(error)) throw error;
  return data?.email !== false;
}
export async function setEmailAlerts(me: ClientIdentity, on: boolean) {
  ok(await db().from("client_alert_prefs").upsert({ contact_id: me.contactId, email: on, updated_at: new Date().toISOString() }));
}
