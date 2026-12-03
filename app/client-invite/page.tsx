import type { Metadata } from "next";
import { AuthMessage, AuthShell } from "@/components/auth/auth-shell";
import { InviteForm } from "@/components/client/invite-form";
import { MIN_PASSWORD, inviteStatus } from "@/lib/client/invites";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Create your login", robots: { index: false }, referrer: "no-referrer" };

export default async function ClientInvitePage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token = "" } = await searchParams;
  const invite = await inviteStatus(token).catch(() => null);
  if (!invite) {
    return (
      <AuthShell eyebrow="Client portal" title="This link has expired">
        <AuthMessage tone="info">
          Invitation links work once, for 7 days. Call <a href="tel:+14804667070" className="font-medium text-primary underline">(480) 466-7070</a> and we&rsquo;ll send a new one.
        </AuthMessage>
      </AuthShell>
    );
  }
  return (
    <AuthShell eyebrow="Client portal" title={invite.firstName ? `Welcome, ${invite.firstName}` : "Welcome"} description="Step 1 of 3: choose a password. Next you'll set up two-step login on your phone.">
      <InviteForm token={token} email={invite.email} min={MIN_PASSWORD} />
    </AuthShell>
  );
}
