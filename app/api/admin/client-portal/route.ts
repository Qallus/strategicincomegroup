import { NextResponse } from "next/server";
import { errorMessage } from "@/lib/errors";
import { requireParticipantManager } from "@/lib/user-management/auth";
import { addFamily, auditFor, portalData, removeFamily, resetTwoStep, saveAlias, saveSettings, searchContacts, setPaused, setTeam } from "@/lib/client/admin";
import { clearClientOwn, setPage } from "@/lib/client/layouts";
import { possibleMatches, setMatch } from "@/lib/client/matches";
import { inviteClient, resendInvite, revokeInvite } from "@/lib/client/invites";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const noStore = { headers: { "cache-control": "no-store" } };

// Dashboard → Clients → Client Portal. Who may do what is enforced in lib/client/*.
async function actorOf(request: Request, token?: string | null) {
  try {
    return { actor: await requireParticipantManager(request, token) };
  } catch (e) {
    const msg = errorMessage(e);
    return { res: NextResponse.json({ error: msg }, { status: /authentication/i.test(msg) ? 401 : 403 }) };
  }
}
const fail = (e: unknown) => NextResponse.json({ error: errorMessage(e) }, { status: 400 });

export async function GET(request: Request) {
  const a = await actorOf(request);
  if (a.res) return a.res;
  const q = new URL(request.url).searchParams;
  try {
    if (q.get("contacts") !== null) return NextResponse.json({ contacts: await searchContacts(a.actor, q.get("contacts") ?? "") }, noStore);
    if (q.get("audit")) return NextResponse.json({ rows: await auditFor(a.actor, q.get("audit")!) }, noStore);
    if (q.get("matches")) return NextResponse.json({ rows: await possibleMatches(a.actor, q.get("matches")!) }, noStore);
    return NextResponse.json(await portalData(a.actor), noStore);
  } catch (e) {
    return fail(e);
  }
}

export async function POST(request: Request) {
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const s = (k: string) => (typeof b[k] === "string" ? (b[k] as string) : "");
  const a = await actorOf(request, s("actionToken") || null);
  if (a.res) return a.res;
  const me = a.actor;
  try {
    switch (b.action) {
      case "invite": await inviteClient(me, s("contactId"), b.isTest === true); break;
      case "resend": await resendInvite(me, s("id")); break;
      case "revoke": await revokeInvite(me, s("id")); break;
      case "pause": await setPaused(me, s("id"), true); break;
      case "resume": await setPaused(me, s("id"), false); break;
      case "reset_two_step": await resetTwoStep(me, s("id"), b.verified === true); break;
      case "team": await setTeam(me, s("id"), s("role") as "planner" | "csa", s("employeeId") || null); break;
      case "family_add": await addFamily(me, s("id"), s("contactId"), s("relationship")); break;
      case "family_remove": await removeFamily(me, s("id"), s("contactId")); break;
      case "match": await setMatch(me, s("id"), s("kind"), s("recordId"), b.on === true); break;
      case "alias": await saveAlias(me, s("name"), s("employeeId") || null); break;
      case "page": await setPage(me, s("page"), b.on === true); break;
      case "layout_clear_own": await clearClientOwn(me, s("id")); break;
      case "settings": await saveSettings(me, { enabled: b.enabled === true, termsBody: s("termsBody"), textAlerts: typeof b.textAlerts === "boolean" ? b.textAlerts : null }); break;
      default: return NextResponse.json({ error: "Unknown action." }, { status: 400 });
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
