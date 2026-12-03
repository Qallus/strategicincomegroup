import "server-only";
import { logClientEvent } from "./access";
import { db, fullName, loadAccount, needVisible, ok, type Actor } from "./admin";
import type { PossibleMatch } from "./types";

// Meetings and event sign-ups made on the public website that may be this client's.
// The same email or name only suggests a match. Staff confirm each one, because spouses can share an email.

const same = (a: unknown, b: string | null) => Boolean(b) && typeof a === "string" && a.trim().toLowerCase() === b!.trim().toLowerCase();
const like = (v: string) => v.trim().replace(/[\%_]/g, "\$&");
type Row = { id: string; name: string; email: string | null; start: string; title: string; contact_id: string | null };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Filter = (q: any) => any;

async function rows(kind: PossibleMatch["kind"], filter: Filter): Promise<Row[]> {
  const q = kind === "meeting"
    ? db().from("bookings").select("id,name:invitee_name,email:invitee_email,start:start_at,contact_id,t:booking_types(name)")
    : db().from("event_registrations").select("id,name,email,contact_id,t:events(title,start_at)");
  const data = ok(await filter(q)) as (Row & { t: { name?: string; title?: string; start_at?: string } | null })[] | null;
  return (data ?? []).map((r) => ({ id: r.id, name: r.name, email: r.email, contact_id: r.contact_id, start: r.start ?? r.t?.start_at ?? "", title: r.t?.name ?? r.t?.title ?? "Meeting" }));
}

async function load(actor: Actor, accountId: string) {
  const a = await loadAccount(accountId);
  await needVisible(actor, a.contact_id);
  const c = ok(await db().from("contacts").select("first_name,last_name,email").eq("id", a.contact_id).single())!;
  return { contactId: a.contact_id, name: fullName(c), email: (c.email as string | null) ?? null };
}

export async function possibleMatches(actor: Actor, accountId: string): Promise<PossibleMatch[]> {
  const me = await load(actor, accountId);
  const out = new Map<string, PossibleMatch>();
  for (const kind of ["meeting", "event"] as const) {
    const [name, email] = kind === "meeting" ? ["invitee_name", "invitee_email"] : ["name", "email"];
    const find: Filter[] = [(q) => q.eq("contact_id", me.contactId).limit(100), (q) => q.is("contact_id", null).ilike(name, like(me.name)).limit(50)];
    if (me.email) find.push((q) => q.is("contact_id", null).ilike(email, like(me.email!)).limit(50));
    for (const f of find) for (const r of await rows(kind, f)) out.set(kind + r.id, { kind, id: r.id, title: r.title, start: r.start, name: r.name, email: r.email, linked: r.contact_id === me.contactId });
  }
  return [...out.values()].sort((x, y) => y.start.localeCompare(x.start));
}

export async function setMatch(actor: Actor, accountId: string, kind: string, recordId: string, on: boolean) {
  if ((kind !== "meeting" && kind !== "event") || !/^[0-9a-f-]{36}$/i.test(recordId)) throw new Error("Not found.");
  const me = await load(actor, accountId);
  const [r] = await rows(kind, (q) => q.eq("id", recordId));
  // Only a suggested record that nobody owns can be linked, and only this client's own can be unlinked.
  const allowed = r && (on ? !r.contact_id && (same(r.email, me.email) || same(r.name, me.name)) : r.contact_id === me.contactId);
  if (!allowed) throw new Error("Not found.");
  const q = db().from(kind === "meeting" ? "bookings" : "event_registrations").update({ contact_id: on ? me.contactId : null }).eq("id", recordId);
  const { data, error } = await (on ? q.is("contact_id", null) : q.eq("contact_id", me.contactId)).select("id");
  if (error?.code === "23505") throw new Error("This client already has a sign-up for that event.");
  if (error) throw error;
  if (!data?.length) throw new Error("That changed while you were looking. Please try again.");
  await logClientEvent({ contactId: me.contactId, actorId: actor.id, actorType: "staff", action: on ? "record_linked" : "record_unlinked", details: { kind, id: recordId, title: r.title } });
}
