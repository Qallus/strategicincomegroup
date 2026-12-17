import "server-only";
import crypto from "crypto";
import { sendSmtpEmail } from "@/lib/email/smtp";
import { emailLogoUrl } from "@/lib/email/logo";
import { ROLES } from "@/lib/rbac/roles";
import { logClientEvent } from "./access";
import { type Actor, db, fullName, hash, loadAccount, needAdmin, ok } from "./admin";

const INVITE_DAYS = 7;
export const MIN_PASSWORD = 12;
export class InviteError extends Error {}
const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_SITE_URL || "https://app.strategicincomegroup.com").replace(/\/$/, "");
const now = () => new Date().toISOString();

export async function inviteClient(actor: Actor, contactId: string, isTest: boolean) {
  needAdmin(actor);
  const contact = ok(await db().from("contacts").select("id,email").eq("id", contactId).maybeSingle());
  if (!contact) throw new Error("Contact not found.");
  await checkInviteAllowed(isTest);
  const email = await checkEmailFree(contact.email, contactId);
  const existing = ok(await db().from("client_accounts").select("id").eq("contact_id", contactId).maybeSingle());
  if (existing) throw new Error("This contact is already in the portal list. Use Resend invite instead.");
  const account = ok(await db().from("client_accounts").insert({ contact_id: contactId, is_test: isTest, created_by: actor.id }).select("id").single());
  await logClientEvent({ contactId, actorId: actor.id, actorType: "staff", action: "invited", details: { test: isTest } });
  return sendInvite(actor, account!.id, contactId, email);
}

export async function resendInvite(actor: Actor, accountId: string) {
  needAdmin(actor);
  const a = await loadAccount(accountId);
  if (a.status !== "invited" || a.profile_id) throw new Error("This client already has a login.");
  await checkInviteAllowed(a.is_test);
  const contact = ok(await db().from("contacts").select("email").eq("id", a.contact_id).maybeSingle());
  const email = await checkEmailFree(contact?.email, a.contact_id);
  return sendInvite(actor, a.id, a.contact_id, email);
}

export async function revokeInvite(actor: Actor, accountId: string) {
  needAdmin(actor);
  const a = await loadAccount(accountId);
  await revokeOpenInvites(a.id);
  await logClientEvent({ contactId: a.contact_id, actorId: actor.id, actorType: "staff", action: "invite_canceled" });
}

async function checkInviteAllowed(isTest: boolean) {
  const s = ok(await db().from("client_portal_settings").select("enabled").single());
  if (!s!.enabled && !isTest) throw new Error("The portal is off, so only test clients can be invited.");
}

/** A login email can belong to one person only. */
async function checkEmailFree(raw: string | null | undefined, contactId: string) {
  const email = (raw ?? "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("Add an email to this contact first.");
  const used = ok(await db().from("profiles").select("id").eq("email", email).limit(1)) ?? [];
  if (used.length) throw new Error(`${email} already has a SIG login. Use a different email for this person.`);
  const open = ok(await db().from("client_invitations").select("client_accounts(contact_id)").eq("email", email).is("used_at", null).is("revoked_at", null).gt("expires_at", now())) ?? [];
  if ((open as unknown as { client_accounts: { contact_id: string } }[]).some((i) => i.client_accounts.contact_id !== contactId)) {
    throw new Error(`${email} already has an open invitation for someone else. Each person needs their own email.`);
  }
  return email;
}

async function sendInvite(actor: Actor, accountId: string, contactId: string, email: string) {
  await revokeOpenInvites(accountId);
  const token = crypto.randomBytes(32).toString("base64url");
  const inv = ok(await db().from("client_invitations").insert({
    account_id: accountId, email, token_hash: hash(token), created_by: actor.id,
    expires_at: new Date(Date.now() + INVITE_DAYS * 86_400_000).toISOString(),
  }).select("id").single());
  let problem: string | null = null;
  try {
    const link = `${appUrl()}/client-invite?token=${token}`;
    const r = await sendSmtpEmail({
      to: email,
      subject: "Your Strategic Income Group client portal",
      html: inviteHtml(link),
      text: `Strategic Income Group has set up a secure client portal for you.\n\nCreate your login (the link works once, for ${INVITE_DAYS} days):\n${link}\n\nYou'll choose a password and set up two-step login. Questions? Call (480) 466-7070.`,
    });
    if (!r.ok) problem = r.reason ?? "The email could not be sent.";
  } catch (e) {
    problem = e instanceof Error ? e.message : "The email could not be sent.";
  }
  ok(await db().from("client_invitations").update(problem ? { send_error: problem.slice(0, 500) } : { sent_at: now() }).eq("id", inv!.id));
  if (problem) throw new Error(`The client was added, but the email didn't send: ${problem}`);
  await logClientEvent({ contactId, actorId: actor.id, actorType: "staff", action: "invite_emailed", details: { email } });
}

async function revokeOpenInvites(accountId: string) {
  ok(await db().from("client_invitations").update({ revoked_at: now() }).eq("account_id", accountId).is("used_at", null).is("revoked_at", null));
}

// ── The client's side (no login yet; the one-time link is the proof) ─────────
const TOKEN = /^[\w-]{43}$/;
const BAD = "This invitation has expired or was already used. Call (480) 466-7070 for a new one.";

export async function inviteStatus(token: string): Promise<{ email: string; firstName: string } | null> {
  if (!TOKEN.test(token)) return null;
  const inv = ok(await db().from("client_invitations").select("email,account_id").eq("token_hash", hash(token)).is("used_at", null).is("revoked_at", null).gt("expires_at", now()).maybeSingle());
  if (!inv) return null;
  const a = await loadAccount(inv.account_id);
  if (a.status !== "invited") return null;
  const c = ok(await db().from("contacts").select("first_name").eq("id", a.contact_id).maybeSingle());
  return { email: inv.email, firstName: c?.first_name ?? "" };
}

export async function acceptInvite(token: string, password: string, ip: string | null): Promise<string> {
  if (!TOKEN.test(token)) throw new InviteError(BAD);
  if (password.length < MIN_PASSWORD || Buffer.byteLength(password) > 72) throw new InviteError(`Use a password of ${MIN_PASSWORD} to 72 characters.`);

  // Claim the link in one step, so two tries at once can't both use it.
  const inv = ok(await db().from("client_invitations").update({ used_at: now() })
    .eq("token_hash", hash(token)).is("used_at", null).is("revoked_at", null).gt("expires_at", now())
    .select("id,account_id,email").maybeSingle());
  if (!inv) throw new InviteError(BAD);

  let userId: string | null = null;
  try {
    const a = await loadAccount(inv.account_id);
    if (a.status !== "invited" || a.profile_id) throw new InviteError(BAD);
    const s = ok(await db().from("client_portal_settings").select("enabled").single());
    if (!s!.enabled && !a.is_test) throw new InviteError("The portal isn't open yet. Call (480) 466-7070 and we'll help.");
    const c = ok(await db().from("contacts").select("first_name,last_name").eq("id", a.contact_id).single())!;
    const made = await db().auth.admin.createUser({ email: inv.email, password, email_confirm: true });
    if (made.error || !made.data.user) {
      if (/registered|exists/i.test(made.error?.message ?? "")) throw new InviteError("This email already has a SIG login. Call (480) 466-7070 and we'll help.");
      if (/password/i.test(made.error?.message ?? "")) throw new InviteError("Please choose a stronger password.");
      throw made.error ?? new Error("Login was not created.");
    }
    userId = made.data.user.id;
    ok(await db().from("profiles").insert({
      id: userId, auth_user_id: userId, email: inv.email, first_name: c.first_name ?? "", last_name: c.last_name ?? "", full_name: fullName(c), role: ROLES.CLIENT, status: "active",
    }));
    const linked = ok(await db().from("client_accounts").update({ profile_id: userId, status: "active", activated_at: now(), updated_at: now() })
      .eq("id", a.id).eq("status", "invited").is("profile_id", null).select("id"));
    if (!linked?.length) throw new InviteError(BAD);
    await logClientEvent({ contactId: a.contact_id, actorId: userId, actorType: "client", action: "account_created", ip });
    return inv.email;
  } catch (e) {
    // Undo, so the same link still works.
    if (userId) {
      await db().from("client_accounts").update({ status: "invited", activated_at: null, profile_id: null }).eq("profile_id", userId);
      await db().from("profiles").delete().eq("id", userId);
      await db().auth.admin.deleteUser(userId).catch(() => {});
    }
    await db().from("client_invitations").update({ used_at: null }).eq("id", inv.id);
    throw e;
  }
}

function inviteHtml(link: string) {
  const f = "font-family:Arial,Helvetica,sans-serif;";
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8f5ef;padding:24px 0"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#fff;border-radius:8px">
<tr><td style="padding:32px 40px 0"><img src="${emailLogoUrl("navy")}" width="180" alt="Strategic Income Group" style="display:block;width:180px;height:auto"></td></tr>
<tr><td style="padding:24px 40px 36px"><h1 style="margin:0 0 12px;font-family:Georgia,serif;font-size:26px;color:#0d2568">Your client portal is ready</h1>
<p style="${f}font-size:16px;line-height:1.6;color:#333">We set up a secure place for you to connect with your Strategic Income Group team.</p>
<p style="${f}font-size:16px;line-height:1.6;color:#333">You&rsquo;ll choose a password, then set up two-step login with an app on your phone.</p>
<p style="margin:28px 0"><a href="${link}" style="display:inline-block;background:#0d2568;color:#fff;text-decoration:none;padding:14px 28px;border-radius:6px;${f}font-size:16px;font-weight:700">Create my login</a></p>
<p style="${f}font-size:14px;line-height:1.6;color:#666">This link works once, for ${INVITE_DAYS} days, and is only for you. Please don&rsquo;t forward it. Questions? Call <a href="tel:+14804667070" style="color:#0d2568">(480) 466-7070</a>.</p>
<p style="margin:24px 0 0;padding-top:18px;border-top:1px solid #e7e1d5;font-family:Georgia,serif;font-size:15px;color:#0d2568">Optimize Your Wealth. Align Your Life. <em style="color:#a5803f">Live with Purpose.</em></p></td></tr></table></td></tr></table>`;
}
