import "server-only";
import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { getVerifiedUser } from "@/lib/auth/claims";
import { checkClientAccess, deniedPath, type ClientIdentity } from "./access";

/** Call at the top of EVERY /client page (a layout alone does not stop the page from running). */
export async function requireClientPage(path = "/client", opts: { beforeTerms?: boolean } = {}): Promise<ClientIdentity> {
  const user = await getVerifiedUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(path)}`);
  const access = await checkClientAccess(user);
  if (!access.ok) redirect(deniedPath(access.reason, path));
  if (!access.client.termsCurrent && !opts.beforeTerms) redirect("/client/welcome");
  return access.client;
}

export class ClientApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

/** Every /api/client route. Which client comes from the login, never from the request. */
export async function requireClient(opts: { beforeTerms?: boolean } = {}): Promise<ClientIdentity> {
  const user = await getVerifiedUser();
  if (!user) throw new ClientApiError("Please sign in.", 401);
  const access = await checkClientAccess(user);
  if (!access.ok) throw new ClientApiError(access.reason === "two_step" || access.reason === "idle" ? "Please sign in again." : "Not allowed.", access.reason === "two_step" || access.reason === "idle" ? 401 : 403);
  if (!access.client.termsCurrent && !opts.beforeTerms) throw new ClientApiError("Please accept the terms first.", 403);
  return access.client;
}

export function clientError(e: unknown) {
  if (e instanceof ClientApiError) return NextResponse.json({ error: e.message }, { status: e.status, headers: { "cache-control": "no-store" } });
  console.error("[client portal]", e);
  return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
}
