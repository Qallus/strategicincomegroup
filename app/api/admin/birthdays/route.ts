import { NextResponse } from "next/server";
import { requireParticipantManager } from "@/lib/user-management/auth";
import {
  birthdayOverview, deleteBirthdayRule, runBirthdays, saveBirthdayRule, saveBirthdaySettings, updateBirthdayEvent,
} from "@/lib/birthdays/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Client birthdays (Dashboard → Clients → Birthdays).
 *   GET                                  settings, rules, upcoming events, templates, filter options
 *   POST { action: "run" }               plan + send due + gift reminders. Coolify calls this hourly with
 *                                        CRON_SECRET (scripts/birthday-cron.mjs); staff can run it too
 *                                        ("force": true sends due items before the send hour).
 *   POST { action: "save_rule", rule }   create / update a rule
 *   POST { action: "delete_rule", id }
 *   POST { action: "update_event", id, patch }
 *   POST { action: "save_settings", settings }
 * Staff = the same roles that manage contacts.
 */
function cronAuthorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  const presented = request.headers.get("x-cron-secret") || request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() || "";
  return Boolean(secret && presented && presented === secret);
}

const fail = (error: unknown, status = 400) => NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status });

async function staff(request: Request) {
  try {
    return { actor: await requireParticipantManager(request) };
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Not allowed.";
    return { res: NextResponse.json({ error: msg }, { status: /authentication|sign in/i.test(msg) ? 401 : 403 }) };
  }
}

export async function GET(request: Request) {
  const s = await staff(request);
  if (s.res) return s.res;
  try {
    return NextResponse.json(await birthdayOverview());
  } catch (error) {
    return fail(error, 500);
  }
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const action = String(body.action ?? "");

  if (action === "run" && cronAuthorized(request)) {
    const result = await runBirthdays().catch((e) => ({ ok: false, errors: [e instanceof Error ? e.message : String(e)] }));
    return NextResponse.json(result, { status: result.ok ? 200 : 500 });
  }

  const s = await staff(request);
  if (s.res) return s.res;
  const actorId = s.actor!.id;
  try {
    switch (action) {
      case "run":
        return NextResponse.json(await runBirthdays({ force: body.force === true }));
      case "save_rule":
        return NextResponse.json({ rule: await saveBirthdayRule((body.rule ?? {}) as Record<string, unknown>, actorId) });
      case "delete_rule":
        return NextResponse.json({ deleted: await deleteBirthdayRule(String(body.id ?? "")) });
      case "update_event":
        return NextResponse.json({ event: await updateBirthdayEvent(String(body.id ?? ""), (body.patch ?? {}) as Record<string, unknown>, actorId) });
      case "save_settings":
        return NextResponse.json({ settings: await saveBirthdaySettings((body.settings ?? {}) as Record<string, unknown>, actorId) });
      default:
        return fail("Unknown action.");
    }
  } catch (error) {
    return fail(error);
  }
}
