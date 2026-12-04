import "server-only";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getVerifiedUser } from "@/lib/auth/claims";
import { dashboardAccess } from "@/lib/auth/dashboard-access";
import { PREVIEW_REFUSAL, VIEW_ROLE_COOKIE, viewedRole } from "@/lib/auth/view-role";
import type { AppRole } from "@/lib/rbac/roles";

/**
 * Keeps "View as" look only on routes that middleware skips (see its matcher). Call it first in
 * every handler that saves or sends. Same rule as middleware: with the cookie set, refuse unless
 * we can tell this person isn't previewing. `open` is for public forms, where a visitor with no
 * login is fine (an old cookie can outlive the login). Who may use the route is still the route's own check.
 */
export async function refusePreview({ open = false } = {}): Promise<NextResponse | null> {
  const cookie = (await cookies()).get(VIEW_ROLE_COOKIE)?.value;
  if (!cookie) return null;
  try {
    const user = await getVerifiedUser();
    if (!user && open) return null;
    if (user) {
      const access = await dashboardAccess(user.id, user.email);
      if (!access || viewedRole({ id: access.id, role: access.role as AppRole }, cookie) === access.role) return null;
    }
  } catch {
    /* can't tell who it is: refuse */
  }
  return NextResponse.json({ error: PREVIEW_REFUSAL }, { status: 403 });
}
