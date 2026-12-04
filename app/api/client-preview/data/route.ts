import { NextResponse } from "next/server";
import { getRealProfile } from "@/lib/auth/server";
import { runPublicRequests } from "@/lib/client/cards";
import type { WidgetDataRequest } from "@/lib/dashboard/types";
import { ROLES } from "@/lib/rbac/roles";

// Weather and markets for "View as Client". Super Admins only, and it only reads.
export async function POST(request: Request) {
  const me = await getRealProfile();
  if (!me || me.status !== "active" || me.role !== ROLES.SUPER_ADMIN) return NextResponse.json({ error: "Not allowed." }, { status: me ? 403 : 401 });
  const b = (await request.json().catch(() => ({}))) as { requests?: unknown };
  const results = await runPublicRequests(Array.isArray(b.requests) ? (b.requests as WidgetDataRequest[]) : []);
  return NextResponse.json({ results }, { headers: { "cache-control": "no-store" } });
}
