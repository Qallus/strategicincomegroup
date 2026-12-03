import { NextResponse } from "next/server";
import { requestIp } from "@/lib/client/access";
import { notReady } from "@/lib/client/documents";
import { ClientApiError, clientError, requireClient } from "@/lib/client/guard";
import { MAX_PHOTO, readOwn, removeOwn, savePhoto } from "@/lib/client/photos";

export const runtime = "nodejs";

// The signed-in client's own photo. Whose photo comes from the login only.
const fail = (e: unknown) => clientError(notReady(e) ? new ClientApiError("Photos aren't ready yet.", 503) : e);

export async function GET() {
  try {
    const me = await requireClient();
    return new Response((await readOwn(me)) as BodyInit, { headers: { "content-type": "image/webp", "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(request: Request) {
  try {
    const me = await requireClient();
    if (Number(request.headers.get("content-length") ?? 0) > MAX_PHOTO + 100_000) throw new ClientApiError("That photo is too big. Please pick a smaller one.", 413);
    const file = (await request.formData().catch(() => null))?.get("file");
    if (!(file instanceof File)) throw new ClientApiError("Please choose a photo.", 400);
    await savePhoto(me, new Uint8Array(await file.arrayBuffer()), requestIp(request));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}

export async function DELETE(request: Request) {
  try {
    await removeOwn(await requireClient(), requestIp(request));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
