import { errorMessage } from "@/lib/errors";
import { NextResponse } from "next/server";
import { requireAdminManager, requireSuperAdmin } from "@/lib/user-management/auth";
import { ROLES } from "@/lib/rbac/roles";
import { deleteItems, listItems, reorder, revealPassword, saveItem, setArchived } from "@/lib/yellow-bus/server";
import type { YellowBusInput } from "@/lib/yellow-bus/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Admin Settings → Yellow Bus.
 *   GET                                   the list (never passwords). Admins + Super Admins.
 *   POST { action: "save", item }         add / edit (password only when a new one is given)   Super Admin
 *   POST { action: "archive" | "restore" | "delete", ids }                                     Super Admin
 *   POST { action: "reorder", ids }                                                            Super Admin
 *   POST { action: "reveal", id }         decrypt one password; logged                         Super Admin
 */
const denied = (error: unknown) => {
  const msg = error instanceof Error ? error.message : "Not allowed.";
  return NextResponse.json({ error: msg }, { status: /authentication|sign in/i.test(msg) ? 401 : 403 });
};
const fail = (error: unknown) => NextResponse.json({ error: errorMessage(error) }, { status: 400 });
const noStore = { headers: { "cache-control": "no-store" } };

export async function GET(request: Request) {
  let actor;
  try {
    actor = await requireAdminManager(request);
  } catch (e) {
    return denied(e);
  }
  try {
    const canManage = actor.role === ROLES.SUPER_ADMIN;
    return NextResponse.json({ items: await listItems({ includeReveals: canManage }), canManage }, noStore);
  } catch (e) {
    return fail(e);
  }
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  let actor;
  try {
    actor = await requireSuperAdmin(request, typeof body.actionToken === "string" ? body.actionToken : null);
  } catch (e) {
    return denied(e);
  }
  const ids = Array.isArray(body.ids) ? (body.ids as unknown[]).filter((x): x is string => typeof x === "string").slice(0, 500) : [];
  try {
    switch (body.action) {
      case "save":
        return NextResponse.json({ id: await saveItem((body.item ?? {}) as YellowBusInput, actor.id) });
      case "archive":
      case "restore":
        if (!ids.length) throw new Error("Nothing selected.");
        await setArchived(ids, body.action === "archive", actor.id);
        return NextResponse.json({ ok: true });
      case "delete":
        if (!ids.length) throw new Error("Nothing selected.");
        await deleteItems(ids);
        return NextResponse.json({ ok: true });
      case "reorder":
        await reorder(ids);
        return NextResponse.json({ ok: true });
      case "reveal": {
        if (typeof body.id !== "string") throw new Error("id is required.");
        return NextResponse.json({ password: await revealPassword(body.id, actor.id) }, noStore);
      }
      default:
        return NextResponse.json({ error: "Unknown action." }, { status: 400 });
    }
  } catch (e) {
    return fail(e);
  }
}
