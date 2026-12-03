import crypto from "node:crypto";
import { sendTemplateForEvent, sendTemplateEmail, experienceMonitorBcc } from "@/lib/email/templates";
import { ROLES, type AppRole, isAssignableRole } from "@/lib/rbac/roles";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { USER_STATUSES, type UserStatus } from "@/lib/user-management/constants";

/** Emails that have "engaged": an active platform account OR a completed Created-for-More
 *  Check-In. For challenge cohorts, completing the Check-In is the act of accepting/starting,
 *  so these emails count as Accepted (not Pending) in the dashboard funnel. */
async function getEngagedEmails(supabase: ReturnType<typeof createSupabaseAdminClient>): Promise<Set<string>> {
  const [profiles, checkIns] = await Promise.all([
    supabase.from("profiles").select("email").eq("status", "active"),
    // Only the Created for More Check-In counts as accepting — not other assessments (e.g.
    // the Energy Audit) that share this table.
    supabase.from("check_in_submissions").select("email").eq("assessment", "created-for-more"),
  ]);
  const set = new Set<string>();
  for (const r of (profiles.data ?? []) as any[]) if (r.email) set.add(String(r.email).toLowerCase());
  for (const r of (checkIns.data ?? []) as any[]) if (r.email) set.add(String(r.email).toLowerCase());
  return set;
}

/** Invitation funnel for the dashboard. Sent = emailed; Accepted = joined the platform OR
 *  completed the Check-In; Pending = emailed/queued, not expired, and not yet engaged. */
export async function getInvitationCounts(): Promise<{ sent: number; pending: number; accepted: number; total: number }> {
  const supabase = createSupabaseAdminClient();
  const now = Date.now();
  const [{ data }, engaged] = await Promise.all([
    supabase.from("user_invitations").select("email,invite_status,expires_at").limit(1000),
    getEngagedEmails(supabase),
  ]);
  const rows = (data ?? []) as any[];
  const isEngaged = (e: any) => Boolean(e) && engaged.has(String(e).toLowerCase());
  const notExpired = (r: any) => !r.expires_at || new Date(r.expires_at).getTime() >= now;
  let sent = 0, pending = 0, accepted = 0;
  for (const r of rows) {
    const acc = r.invite_status === "accepted" || isEngaged(r.email);
    if (r.invite_status === "sent" || r.invite_status === "accepted") sent++;
    if (acc) accepted++;
    else if ((r.invite_status === "pending" || r.invite_status === "sent") && notExpired(r)) pending++;
  }
  return { sent, pending, accepted, total: rows.length };
}

/** Recent invitations for the dashboard stat modals. `engaged` marks people who've joined the
 *  platform or completed the Check-In — used to move them out of Pending and into Accepted. */
export async function getRecentInvitations(limit = 200) {
  const supabase = createSupabaseAdminClient();
  const [{ data }, engaged] = await Promise.all([
    supabase
      .from("user_invitations")
      .select("id,email,phone,role,invite_status,created_at,sent_at,accepted_at,expires_at,metadata")
      .order("created_at", { ascending: false })
      .limit(limit),
    getEngagedEmails(supabase),
  ]);
  return (data ?? []).map((r: any) => ({
    id: r.id as string,
    email: (r.email ?? r.phone ?? "—") as string,
    role: r.role as string,
    status: r.invite_status as string,
    engaged: Boolean(r.email) && engaged.has(String(r.email).toLowerCase()),
    created_at: r.created_at as string,
    sent_at: r.sent_at as string | null,
    accepted_at: r.accepted_at as string | null,
    expires_at: r.expires_at as string | null,
    inviteUrl: (r.metadata?.inviteUrl ?? null) as string | null,
  }));
}

export type DashboardInvitation = Awaited<ReturnType<typeof getRecentInvitations>>[number];

export async function getUserManagementData() {
  try {
    const supabase = createSupabaseAdminClient();
    const [profiles, invitations, activity, preferences, links, submissions, notifications, participants] = await Promise.all([
      supabase
        .from("profiles")
        .select("*, participants:related_participant_id(id,first_name,last_name,email,phone,wave,participant_type)")
        .order("created_at", { ascending: false })
        .limit(100),
      supabase.from("user_invitations").select("*").order("created_at", { ascending: false }).limit(100),
      supabase.from("user_activity_logs").select("*").order("created_at", { ascending: false }).limit(100),
      supabase.from("user_preferences").select("*").order("updated_at", { ascending: false }).limit(100),
      supabase
        .from("participant_user_links")
        .select("*, participants(id,first_name,last_name,email), user:profiles!participant_user_links_user_id_fkey(id,full_name,email)")
        .order("created_at", { ascending: false })
        .limit(100),
      supabase.from("form_submissions").select("*").order("created_at", { ascending: false }).limit(100),
      supabase.from("notifications").select("*").order("created_at", { ascending: false }).limit(100),
      supabase
        .from("participants")
        .select("id,first_name,last_name,email,phone,participant_type,wave,check_in_status,journey_status,created_at")
        .order("created_at", { ascending: false })
        .limit(500),
    ]);

    return {
      profiles: profiles.data ?? [],
      invitations: invitations.data ?? [],
      activity: activity.data ?? [],
      preferences: preferences.data ?? [],
      links: links.data ?? [],
      submissions: submissions.data ?? [],
      notifications: notifications.data ?? [],
      participants: participants.data ?? [],
      error:
        profiles.error?.message ??
        invitations.error?.message ??
        activity.error?.message ??
        preferences.error?.message ??
        links.error?.message ??
        submissions.error?.message ??
        notifications.error?.message ??
        participants.error?.message ??
        null,
    };
  } catch (error) {
    return {
      profiles: [],
      invitations: [],
      activity: [],
      preferences: [],
      links: [],
      submissions: [],
      notifications: [],
      participants: [],
      error: error instanceof Error ? error.message : "Unable to load user management data.",
    };
  }
}

export async function createUserInvitation(input: {
  email?: string;
  phone?: string;
  role: AppRole;
  inviteMethod: "email" | "sms" | "manual";
  invitedBy?: string;
  scheduledSendAt?: string | null; // ISO; when in the future, the invite email is sent later by the cron
}) {
  if (!input.email && !input.phone) {
    throw new Error("Email or phone is required.");
  }
  if (!isAssignableRole(input.role)) {
    throw new Error("Invalid role.");
  }

  const supabase = createSupabaseAdminClient();
  const inviteToken = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + 14);
  const scheduleFor =
    input.scheduledSendAt && new Date(input.scheduledSendAt).getTime() > Date.now()
      ? new Date(input.scheduledSendAt).toISOString()
      : null;

  const { data: invitation, error } = await supabase
    .from("user_invitations")
    .insert({
      email: input.email?.trim().toLowerCase() ?? null,
      phone: input.phone?.trim() ?? null,
      role: input.role,
      invited_by: input.invitedBy ?? null,
      invite_method: input.inviteMethod,
      invite_status: "pending",
      invite_token: inviteToken,
      sent_at: null,
      scheduled_send_at: scheduleFor,
      expires_at: expiresAt.toISOString(),
    })
    .select("*")
    .single();

  if (error) throw error;

  // Scheduled or non-email invites: store the accept URL and defer the send.
  if (input.email && input.inviteMethod === "email" && !scheduleFor) {
    const inviteUrl = `${(process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_SITE_URL || "https://app.strategicincomegroup.com").replace(/\/$/, "")}/accept-invite?token=${inviteToken}`;
    try {
      const emailResult = await sendTemplateForEvent({
        eventKey: "user_invitation",
        actorUserId: input.invitedBy,
        bcc: await experienceMonitorBcc(),
        recipient: {
          email: input.email,
          phone: input.phone,
          role: input.role,
          status: "invited",
          merge_data: { invite_url: inviteUrl },
        },
        fallback: {
          subject: "You have been invited to the SIG Dashboard",
          html: `<p>You have been invited to the SIG Dashboard.</p><p><a href="{{invite_url}}">Accept your invitation</a></p>`,
          text: `You have been invited to the SIG Dashboard. Accept your invitation: {{invite_url}}`,
        },
      });

      await supabase
        .from("user_invitations")
        .update({
          invite_status: emailResult.skipped ? "pending" : "sent",
          sent_at: emailResult.skipped ? null : new Date().toISOString(),
          metadata: {
            ...(invitation.metadata ?? {}),
            inviteUrl,
            emailSkipped: emailResult.skipped,
            emailReason: emailResult.reason ?? null,
            providerMessageId: emailResult.messageId ?? null,
          },
          updated_at: new Date().toISOString(),
        })
        .eq("id", invitation.id);
    } catch (sendError) {
      const message = sendError instanceof Error ? sendError.message : "SMTP send failed.";
      await supabase
        .from("user_invitations")
        .update({
          invite_status: "failed",
          metadata: { ...(invitation.metadata ?? {}), inviteUrl, emailError: message },
          updated_at: new Date().toISOString(),
        })
        .eq("id", invitation.id);
      throw new Error(`Invitation was saved, but email failed: ${message}`);
    }
  } else {
    const inviteUrl = `${(process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_SITE_URL || "https://app.strategicincomegroup.com").replace(/\/$/, "")}/accept-invite?token=${inviteToken}`;
    await supabase
      .from("user_invitations")
      .update({
        metadata: { ...(invitation.metadata ?? {}), inviteUrl },
        updated_at: new Date().toISOString(),
      })
      .eq("id", invitation.id);
  }

  await logUserActivity({
    actorUserId: input.invitedBy,
    action: "user_invited",
    entityType: "user_invitations",
    entityId: invitation.id,
    metadata: { email: input.email, phone: input.phone, role: input.role, inviteMethod: input.inviteMethod },
  });

  await supabase.from("notifications").insert({
    type: input.inviteMethod === "sms" ? "user_invited_by_sms" : "user_invited_by_email",
    title: "User invited",
    message: `A ${input.role} invitation was created for ${input.email ?? input.phone}.`,
    destination: "dashboard",
    status: "queued",
    actor_user_id: input.invitedBy ?? null,
    metadata: { invitationId: invitation.id },
  });

  return invitation;
}

/** Send invitation emails that were scheduled for a future time and are now due. Called by
 * the invitations cron. Returns per-invite results. */
export async function sendDueInvitations(input: { limit?: number } = {}) {
  const supabase = createSupabaseAdminClient();
  const now = new Date().toISOString();
  const limit = Math.min(Math.max(Number(input.limit ?? 50), 1), 200);

  const { data: due } = await supabase
    .from("user_invitations")
    .select("*")
    .eq("invite_status", "pending")
    .eq("invite_method", "email")
    .not("scheduled_send_at", "is", null)
    .lte("scheduled_send_at", now)
    .is("sent_at", null)
    .order("scheduled_send_at", { ascending: true })
    .limit(limit);

  const results: { id: string; status: string; error?: string }[] = [];
  for (const inv of due ?? []) {
    if (!inv.email) { results.push({ id: inv.id, status: "skipped" }); continue; }
    const inviteUrl =
      (inv.metadata as any)?.inviteUrl ||
      `${process.env.NEXT_PUBLIC_SITE_URL ?? ""}/accept-invite?token=${inv.invite_token}`;
    try {
      const emailResult = await sendTemplateForEvent({
        eventKey: "user_invitation",
        actorUserId: inv.invited_by ?? undefined,
        bcc: await experienceMonitorBcc(),
        recipient: { email: inv.email, role: inv.role, status: "invited", merge_data: { invite_url: inviteUrl } },
        fallback: {
          subject: "You have been invited to the SIG Dashboard",
          html: `<p>You have been invited to the SIG Dashboard.</p><p><a href="{{invite_url}}">Accept your invitation</a></p>`,
          text: `You have been invited to the SIG Dashboard. Accept your invitation: {{invite_url}}`,
        },
      });
      await supabase
        .from("user_invitations")
        .update({
          invite_status: emailResult.skipped ? "pending" : "sent",
          sent_at: emailResult.skipped ? null : new Date().toISOString(),
          metadata: { ...(inv.metadata ?? {}), inviteUrl, emailSkipped: emailResult.skipped, emailReason: emailResult.reason ?? null },
          updated_at: new Date().toISOString(),
        })
        .eq("id", inv.id);
      results.push({ id: inv.id, status: emailResult.skipped ? "skipped" : "sent" });
    } catch (e) {
      const message = e instanceof Error ? e.message : "Send failed.";
      await supabase.from("user_invitations").update({ invite_status: "failed", metadata: { ...(inv.metadata ?? {}), emailError: message }, updated_at: new Date().toISOString() }).eq("id", inv.id);
      results.push({ id: inv.id, status: "failed", error: message });
    }
  }

  return { processed: results.length, sent: results.filter((r) => r.status === "sent").length, results };
}

export async function acceptUserInvitation(input: {
  token: string;
  firstName: string;
  lastName: string;
  password: string;
  phone?: string;
}) {
  if (!input.token) throw new Error("Invitation token is required.");
  if (!input.password || input.password.length < 8) {
    throw new Error("Password must be at least 8 characters.");
  }

  const supabase = createSupabaseAdminClient();
  const { data: invitation, error: invitationError } = await supabase
    .from("user_invitations")
    .select("*")
    .eq("invite_token", input.token)
    .maybeSingle();

  if (invitationError) throw invitationError;
  if (!invitation) throw new Error("Invitation not found.");
  if (invitation.invite_status === "accepted") throw new Error("Invitation has already been accepted.");
  if (invitation.invite_status === "revoked") throw new Error("Invitation has been revoked.");
  if (invitation.expires_at && new Date(invitation.expires_at).getTime() < Date.now()) {
    await supabase
      .from("user_invitations")
      .update({ invite_status: "expired", updated_at: new Date().toISOString() })
      .eq("id", invitation.id);
    throw new Error("Invitation has expired.");
  }
  if (!invitation.email) throw new Error("Email invitations are required for account setup.");
  if (!isAssignableRole(invitation.role)) throw new Error("Invitation role is invalid.");

  const email = invitation.email.trim().toLowerCase();
  const { data: authData, error: authError } = await supabase.auth.admin.createUser({
    email,
    password: input.password,
    email_confirm: true,
    phone: input.phone || invitation.phone || undefined,
    user_metadata: {
      first_name: input.firstName,
      last_name: input.lastName,
      invited_by: invitation.invited_by,
    },
  });

  if (authError) throw authError;
  if (!authData.user) throw new Error("Supabase Auth user could not be created.");

  const profile = await upsertProfile({
    authUserId: authData.user.id,
    firstName: input.firstName,
    lastName: input.lastName,
    email,
    phone: input.phone || invitation.phone || undefined,
    role: invitation.role,
    status: "active",
    invitedBy: invitation.invited_by ?? undefined,
    actorUserId: invitation.invited_by ?? undefined,
  });

  await supabase
    .from("user_invitations")
    .update({
      invite_status: "accepted",
      accepted_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      metadata: { ...(invitation.metadata ?? {}), acceptedProfileId: profile.id },
    })
    .eq("id", invitation.id);

  await logUserActivity({
    userId: profile.id,
    actorUserId: invitation.invited_by ?? undefined,
    action: "invite_accepted",
    entityType: "user_invitations",
    entityId: invitation.id,
    metadata: { email, role: invitation.role },
  });

  await supabase.from("notifications").insert({
    type: "invite_accepted",
    title: "Invitation accepted",
    message: `${profile.full_name || email} accepted an SIG Dashboard invitation.`,
    destination: "dashboard",
    status: "queued",
    user_id: profile.id,
    actor_user_id: invitation.invited_by ?? null,
    metadata: { invitationId: invitation.id },
  });

  // Auto-responder: participants AND facilitators receive the "Challenge Accepted" email
  // the moment they accept their 6-Week Challenge invite. Best-effort — never fail the
  // acceptance over a mail error.
  if (invitation.role === ROLES.PARTICIPANT || invitation.role === ROLES.FACILITATOR) {
    try {
      const { data: tpl } = await supabase
        .from("email_templates")
        .select("id")
        .eq("slug", "6wc-00-challenge-accepted")
        .maybeSingle();
      if (tpl?.id) {
        await sendTemplateEmail({
          templateId: tpl.id,
          recipient: {
            email,
            first_name: input.firstName,
            last_name: input.lastName,
            full_name: `${input.firstName} ${input.lastName}`.trim(),
          },
        });
      }
    } catch (e) {
      console.error("[accept-invite] Challenge Accepted auto-responder failed", e instanceof Error ? e.message : e);
    }
  }

  return { email, profile };
}

export async function getUserManagementProfile(id: string) {
  const supabase = createSupabaseAdminClient();
  const [profile, activity, links, submissions] = await Promise.all([
    supabase
      .from("profiles")
      .select("*, participants:related_participant_id(id,first_name,last_name,email,phone,wave,participant_type)")
      .eq("id", id)
      .maybeSingle(),
    supabase
      .from("user_activity_logs")
      .select("*")
      .or(`user_id.eq.${id},actor_user_id.eq.${id}`)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("participant_user_links")
      .select("*, participants(id,first_name,last_name,email,phone,wave,participant_type)")
      .eq("user_id", id)
      .order("created_at", { ascending: false }),
    supabase.from("form_submissions").select("*").eq("user_id", id).order("created_at", { ascending: false }).limit(50),
  ]);

  return {
    profile: profile.data,
    activity: activity.data ?? [],
    links: links.data ?? [],
    submissions: submissions.data ?? [],
    error: profile.error?.message ?? activity.error?.message ?? links.error?.message ?? submissions.error?.message ?? null,
  };
}

export async function upsertProfile(input: {
  id?: string;
  authUserId?: string;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  role: AppRole;
  status: UserStatus;
  avatarUrl?: string;
  invitedBy?: string;
  relatedParticipantId?: string;
  notes?: string;
  actorUserId?: string;
  statusChangeReason?: string;
}) {
  if (!isAssignableRole(input.role)) throw new Error("Invalid role.");
  if (!USER_STATUSES.includes(input.status)) throw new Error("Invalid status.");

  const supabase = createSupabaseAdminClient();
  const fullName = `${input.firstName} ${input.lastName}`.trim();
  const normalizedEmail = input.email.trim().toLowerCase();

  const existing = input.id
    ? await supabase.from("profiles").select("id,role,status").eq("id", input.id).maybeSingle()
    : await supabase.from("profiles").select("id,role,status").eq("email", normalizedEmail).maybeSingle();

  const previous = existing.data;
  if (previous?.role === ROLES.CLIENT) throw new Error("This is a client login. Manage it in Clients → Client Portal.");
  const profileId = input.id ?? input.authUserId;
  if (!profileId && !previous?.id) {
    throw new Error("A Supabase Auth user id is required to create a profile.");
  }

  const { data: profile, error } = await supabase
    .from("profiles")
    .upsert(
      {
        id: previous?.id ?? profileId,
        auth_user_id: input.authUserId ?? previous?.id ?? profileId,
        first_name: input.firstName,
        last_name: input.lastName,
        full_name: fullName,
        email: normalizedEmail,
        phone: input.phone || null,
        role: input.role,
        status: input.status,
        avatar_url: input.avatarUrl || null,
        invited_by: input.invitedBy || null,
        related_participant_id: input.relatedParticipantId || null,
        notes: input.notes || null,
        status_changed_by: previous?.status !== input.status ? input.actorUserId ?? null : null,
        status_changed_at: previous?.status !== input.status ? new Date().toISOString() : null,
        status_change_reason: previous?.status !== input.status ? input.statusChangeReason ?? null : null,
        role_changed_by: previous?.role !== input.role ? input.actorUserId ?? null : null,
        role_changed_at: previous?.role !== input.role ? new Date().toISOString() : null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "id" },
    )
    .select("*")
    .single();

  if (error) throw error;

  if (previous?.role !== input.role) {
    await supabase.from("role_assignment_history").insert({
      user_id: profile.id,
      previous_role: previous?.role ?? null,
      new_role: input.role,
      changed_by: input.actorUserId ?? null,
    });
  }

  await logUserActivity({
    userId: profile.id,
    actorUserId: input.actorUserId,
    action: previous ? "user_edited" : "user_created",
    entityType: "profiles",
    entityId: profile.id,
    metadata: { role: input.role, status: input.status },
  });

  return profile;
}

// Permanently delete a user: removes their Supabase Auth login AND their profile
// row. All FK references to profiles(id) are `on delete set null`/`cascade`, so
// dependent records clean up automatically. Guard rails (self/owner/super-admin)
// live in the API route. NOTE: do not set logUserActivity.userId to the deleted
// id — the profile is gone, so we log against the actor + metadata only.
export async function deleteUserProfile(input: { id: string; actorUserId?: string }) {
  const supabase = createSupabaseAdminClient();

  const { data: profile, error: loadError } = await supabase
    .from("profiles")
    .select("id, auth_user_id, email, full_name, role")
    .eq("id", input.id)
    .maybeSingle();
  if (loadError) throw loadError;
  if (!profile) throw new Error("User not found.");

  // Remove the auth login first so they can't sign in even if a later step fails.
  const authId = profile.auth_user_id ?? profile.id;
  if (authId) {
    try {
      await supabase.auth.admin.deleteUser(authId);
    } catch {
      // Profile may have no backing auth user (e.g. a manually-created record) —
      // or the profiles.id → auth.users cascade already removed it. Either is fine.
    }
  }

  // Explicit profile delete (no-op if an auth cascade already removed it).
  const { error: deleteError } = await supabase.from("profiles").delete().eq("id", input.id);
  if (deleteError) throw deleteError;

  await logUserActivity({
    actorUserId: input.actorUserId,
    action: "user_deleted",
    entityType: "profiles",
    entityId: input.id,
    metadata: { email: profile.email, role: profile.role, name: profile.full_name },
  });

  return { id: input.id, email: profile.email };
}

export async function logUserActivity(input: {
  userId?: string;
  actorUserId?: string;
  action: string;
  entityType?: string;
  entityId?: string;
  metadata?: Record<string, unknown>;
}) {
  const supabase = createSupabaseAdminClient();
  await supabase.from("user_activity_logs").insert({
    user_id: input.userId ?? null,
    actor_user_id: input.actorUserId ?? null,
    action: input.action,
    entity_type: input.entityType ?? null,
    entity_id: input.entityId ?? null,
    metadata: input.metadata ?? {},
  });
}
