import { NextResponse } from "next/server";
import { errorMessage } from "@/lib/errors";
import { requireParticipantManager } from "@/lib/user-management/auth";
import { GraphError } from "@/lib/microsoft/graph";
import { attachment, getMessage, isFolder, listMessages, respond, sendMail, setRead } from "@/lib/microsoft/mail";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Dashboard → Emails → My Outlook. Always the signed-in staff member's OWN mailbox, through
 * their own Microsoft 365 sign-in; there is no way to name another mailbox.
 *   GET ?action=list&folder=inbox|sentitems|drafts|archive|deleteditems&q=&next=
 *   GET ?action=message&id=
 *   GET ?action=attachment&id=&att=          streams the file
 *   POST { action: "send", to, cc, subject, text }
 *   POST { action: "respond", id, mode: reply|replyAll|forward, text, to? }
 *   POST { action: "read", id, isRead }
 */
async function staff(request: Request, actionToken?: string | null) {
  try {
    return { actor: await requireParticipantManager(request, actionToken) };
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Not allowed.";
    return { res: NextResponse.json({ error: msg }, { status: /authentication|sign in/i.test(msg) ? 401 : 403 }) };
  }
}

const fail = (e: unknown) => {
  const status = e instanceof GraphError ? (e.status >= 400 && e.status < 600 ? e.status : 502) : 500;
  const message =
    e instanceof GraphError && e.status === 403
      ? "Microsoft 365 didn't allow mail access. Reconnect Microsoft 365 (Settings) to allow Outlook mail."
      : errorMessage(e);
  return NextResponse.json({ error: message, code: e instanceof GraphError ? e.code ?? null : null }, { status });
};
const need = (v: unknown, what: string) => {
  if (typeof v !== "string" || !v.trim()) throw new GraphError(`${what} is required.`, 400);
  return v.trim();
};

export async function GET(request: Request) {
  const s = await staff(request);
  if (s.res) return s.res;
  const me = s.actor.id;
  const q = new URL(request.url).searchParams;
  try {
    switch (q.get("action")) {
      case "list": {
        const folder = q.get("folder") ?? "inbox";
        if (!isFolder(folder)) throw new GraphError("Unknown folder.", 400);
        return NextResponse.json(await listMessages(me, { folder, search: q.get("q"), next: q.get("next") }));
      }
      case "message":
        return NextResponse.json({ message: await getMessage(me, need(q.get("id"), "id")) });
      case "attachment": {
        const { res, name, contentType } = await attachment(me, need(q.get("id"), "id"), need(q.get("att"), "att"));
        return new NextResponse(res.body, {
          headers: {
            "content-type": contentType,
            "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
            "x-content-type-options": "nosniff",
            "cache-control": "private, no-store",
          },
        });
      }
      default:
        return NextResponse.json({ error: "Unknown action." }, { status: 400 });
    }
  } catch (e) {
    return fail(e);
  }
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const s = await staff(request, typeof body.actionToken === "string" ? body.actionToken : null);
  if (s.res) return s.res;
  const me = s.actor.id;
  try {
    switch (body.action) {
      case "send":
        await sendMail(me, { to: body.to, cc: body.cc, subject: body.subject, text: body.text });
        return NextResponse.json({ ok: true });
      case "respond":
        await respond(me, need(body.id, "id"), { mode: body.mode, text: body.text, to: body.to });
        return NextResponse.json({ ok: true });
      case "read":
        await setRead(me, need(body.id, "id"), body.isRead !== false);
        return NextResponse.json({ ok: true });
      default:
        return NextResponse.json({ error: "Unknown action." }, { status: 400 });
    }
  } catch (e) {
    return fail(e);
  }
}
