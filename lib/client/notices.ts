import "server-only";
import { appUrl, emailShell } from "@/lib/booking/notify";
import { sendSmtpEmail } from "@/lib/email/smtp";
import { CONTACT } from "@/lib/public-site/site-data";
import { sendPushToUser } from "@/lib/push/web-push";
import { sendSms } from "@/lib/twilio/sms";
import type { ClientIdentity } from "./access";
import { db, ok } from "./admin";
import { alertChoices, textState } from "./alerts";
import { choiceOn } from "./alert-topics";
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
/** Texts only go out 8 am to 8 pm, Arizona time. */
const textHours = () => {
  const h = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: "America/Phoenix" }).format(new Date()));
  return h >= 8 && h < 20;
};
const EMAIL_GAP = 10 * 60_000;

/** Never throws: an alert must not undo the thing it's about. */
export async function tellClient(contactId: string, kind: NoticeKind) {
  try {
    const [a, set] = await Promise.all([
      db().from("client_accounts").select("profile_id,status,is_test").eq("contact_id", contactId).maybeSingle().then(ok),
      db().from("client_portal_settings").select("*").maybeSingle().then(ok),
    ]);
    if (!a?.profile_id || a.status !== "active" || (!set?.enabled && !a.is_test)) return;
    const k = KINDS[kind];
    const since = new Date(Date.now() - EMAIL_GAP).toISOString();
    const choices = (await alertChoices(contactId)) ?? {};
    const bell = choiceOn(choices, "bell", kind);
    const [row, recent, prefs, c] = await Promise.all([
      db().from("client_notifications").insert({ contact_id: contactId, type: kind, title: k.title, href: k.href, ...(bell ? {} : { hidden: true, read_at: new Date().toISOString() }) }).select("id").single().then(ok),
      db().from("client_notifications").select("id", { count: "exact", head: true }).eq("contact_id", contactId).eq("type", kind).gte("emailed_at", since),
      db().from("client_alert_prefs").select("email").eq("contact_id", contactId).maybeSingle().then(ok),
      db().from("contacts").select("first_name,email").eq("id", contactId).single().then(ok),
    ]);
    if (choiceOn(choices, "push", kind)) await sendPushToUser(a.profile_id, { title: "Strategic Income Group", body: k.title, url: k.href, tag: `client-${kind}` }).catch(() => 0);
    if (set?.text_alerts === true && choiceOn(choices, "sms", kind) && textHours()) await textClient(contactId, kind, row!.id, since).catch((e) => console.error("[client alerts] text", e instanceof Error ? e.message : e));
    if (recent.count || prefs?.email === false || !choiceOn(choices, "email", kind) || !c?.email) return;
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

async function textClient(contactId: string, kind: NoticeKind, id: string, since: string) {
  const [t, recent] = await Promise.all([
    textState(contactId),
    db().from("client_notifications").select("id", { count: "exact", head: true }).eq("contact_id", contactId).eq("type", kind).gte("texted_at", since),
  ]);
  if (recent.error) throw recent.error;
  if (!t.on || !t.to || recent.count) return;
  await sendSms({ to: t.to, body: `Strategic Income Group: ${KINDS[kind].title}. Sign in to see it: ${appUrl()}${KINDS[kind].href} Reply STOP to opt out, HELP for help.` });
  await db().from("client_notifications").update({ texted_at: new Date().toISOString() }).eq("id", id);
}

export async function clientNotices(contactId: string): Promise<ClientNotice[] | null> {
  const { data, error } = await db().from("client_notifications").select("*").eq("contact_id", contactId).order("created_at", { ascending: false }).limit(100);
  if (error) {
    if (notReady(error)) return null;
    throw error;
  }
  return (data ?? []).filter((n) => !n.hidden).map((n) => ({ id: n.id, title: n.title, href: n.href, read: Boolean(n.read_at), at: n.created_at }));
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

export async function setEmailAlerts(me: ClientIdentity, on: boolean) {
  ok(await db().from("client_alert_prefs").upsert({ contact_id: me.contactId, email: on, updated_at: new Date().toISOString() }));
}
