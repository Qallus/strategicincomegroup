import { NextResponse } from "next/server";
import { getRealProfile } from "@/lib/auth/server";
import { VIEW_ROLE_COOKIE, VIEW_ROLE_SECONDS, VIEW_ROLES, viewRoleValue } from "@/lib/auth/view-role";
import { ROLES } from "@/lib/rbac/roles";

// Start or stop viewing the dashboard as another role. Real Super Admins only.
export async function POST(request: Request) {
  const me = await getRealProfile();
  if (!me || me.status !== "active" || me.role !== ROLES.SUPER_ADMIN) return NextResponse.json({ error: "Only a Super Admin can do that." }, { status: 403 });
  const { role } = (await request.json().catch(() => ({}))) as { role?: unknown };
  const pick = VIEW_ROLES.find((r) => r === role);
  if (!pick && role !== ROLES.SUPER_ADMIN) return NextResponse.json({ error: "Unknown role." }, { status: 400 });
  const res = NextResponse.json({ ok: true });
  res.cookies.set(VIEW_ROLE_COOKIE, pick ? viewRoleValue(pick, me.id) : "", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: pick ? VIEW_ROLE_SECONDS : 0 });
  return res;
}
