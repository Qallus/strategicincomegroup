import "server-only";
import { formatPhone, phoneKey, toE164 } from "@/lib/sms/contacts";
import { logClientEvent, type ClientIdentity } from "./access";
import { db, ok } from "./admin";
import { isChoice, type AlertSettings } from "./alert-topics";
import { notReady } from "./documents";
import { ClientApiError } from "./guard";

// What a client wants to hear about. Whose settings always comes from the login.

const PORTAL = "client_portal";
const digits = (phone: string | null | undefined) => (phone ?? "").replace(/\s*(x|ext\.?)\s*\d+$/i, "");

export async function alertChoices(contactId: string): Promise<Record<string, boolean> | null> {
  const { data, error } = await db().from("client_alert_choices").select("channel,topic,is_on").eq("contact_id", contactId);
  if (error) {
    if (notReady(error)) return null;
    throw error;
  }
  return Object.fromEntries((data ?? []).map((r) => [`${r.channel}:${r.topic}`, r.is_on as boolean]));
}

/** The client's number and whether SIG may text it. A lookup that fails counts as "no". */
export async function textState(contactId: string) {
  const c = ok(await db().from("contacts").select("phone,sms_opt_in").eq("id", contactId).single())!;
  const key = phoneKey(digits(c.phone));
  if (key.length < 10) return { key: "", to: null, on: false, stopped: false, source: null as string | null };
  const stop = ok(await db().from("sms_opt_outs").select("source").eq("phone_key", key).maybeSingle());
  return { key, to: toE164(digits(c.phone)), on: c.sms_opt_in === true && !stop, stopped: Boolean(stop) && stop!.source !== PORTAL, source: (stop?.source as string | undefined) ?? null };
}

export async function alertSettings(contactId: string): Promise<AlertSettings> {
  const [choices, prefs, texts, set] = await Promise.all([
    alertChoices(contactId),
    db().from("client_alert_prefs").select("email").eq("contact_id", contactId).maybeSingle(),
    textState(contactId),
    db().from("client_portal_settings").select("*").maybeSingle().then(ok),
  ]);
  if (prefs.error && !notReady(prefs.error)) throw prefs.error;
  return {
    ready: choices !== null, email: prefs.data?.email !== false, choices: choices ?? {},
    texts: { phone: texts.to ? formatPhone(texts.to) : null, on: texts.on, stopped: texts.stopped, alerts: set?.text_alerts === true },
  };
}

export async function setChoice(me: ClientIdentity, channel: unknown, topic: unknown, on: boolean) {
  if (!isChoice(channel, topic)) throw new ClientApiError("Unknown choice.", 400);
  ok(await db().from("client_alert_choices").upsert({ contact_id: me.contactId, channel, topic, is_on: on, updated_at: new Date().toISOString() }, { onConflict: "contact_id,channel,topic" }));
}

/** All texts from SIG, for this client's number. Never undoes a STOP reply. */
export async function setTexts(me: ClientIdentity, on: boolean, agreed: boolean, ip: string | null, agent: string | null) {
  const t = await textState(me.contactId);
  if (!t.key) throw new ClientApiError("We don't have a mobile number for you. Please add one in Profile.", 400);
  if (on && !agreed) throw new ClientApiError("Please agree to get texts first.", 400);
  if (on && t.stopped) throw new ClientApiError("You replied STOP to our texts. To get them again, reply START to one of our texts.", 409);
  if (on === t.on) return;
  if (on) {
    if (t.source) ok(await db().from("sms_opt_outs").delete().eq("phone_key", t.key).eq("source", PORTAL));
    ok(await db().from("contacts").update({ sms_opt_in: true, updated_at: new Date().toISOString() }).eq("id", me.contactId));
  } else {
    // The number is what stops texts, so it goes first. An earlier STOP reply is kept as it was.
    ok(await db().from("sms_opt_outs").upsert({ phone_key: t.key, phone: t.to, source: PORTAL, opted_out_at: new Date().toISOString() }, { onConflict: "phone_key", ignoreDuplicates: true }));
    ok(await db().from("contacts").update({ sms_opt_in: false, updated_at: new Date().toISOString() }).eq("id", me.contactId));
  }
  ok(await db().from("consent_events").insert({ entity_type: "contact", entity_id: me.contactId, channel: "sms", event_type: on ? "opt_in" : "opt_out", source: "web_form", ip_address: ip, user_agent: agent?.slice(0, 300) ?? null }));
  await logClientEvent({ contactId: me.contactId, actorId: me.profileId, actorType: "client", action: on ? "texts_on" : "texts_off", ip });
}
