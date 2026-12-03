import { Suspense } from "react";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth/auth-shell";
import { LoginForm } from "@/components/auth/login-form";
import { getCurrentProfile, isActiveDashboardProfile } from "@/lib/auth/server";
import { ROLES } from "@/lib/rbac/roles";
import { safeNextPath } from "@/lib/auth/safe-next";

export const metadata = {
  title: "Login",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams?: Promise<{ next?: string }>;
}) {
  const profile = await getCurrentProfile();
  const { next } = (await searchParams) ?? {};

  // Dashboard roles AND participants land on the dashboard (participants get a scoped,
  // sidebar dashboard — the layout + shell render their nav and ParticipantDashboard).
  if (profile?.status === "active" && profile.role === ROLES.CLIENT) redirect("/client");
  if (isActiveDashboardProfile(profile)) {
    redirect(safeNextPath(next));
  }

  return (
    <AuthShell
      eyebrow="Welcome back"
      title="Sign in"
      description="Sign in to your Strategic Income Group account."
      footer={
        <>
          Need access? Call{" "}
          <a href="tel:+14804667070" className="font-medium text-primary hover:underline">
            (480) 466-7070
          </a>
        </>
      }
    >
      <Suspense>
        <LoginForm />
      </Suspense>
    </AuthShell>
  );
}
