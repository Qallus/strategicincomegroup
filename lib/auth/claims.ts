import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

export type VerifiedUser = { id: string; email: string | null; aal: string | null; sessionId: string | null };

/**
 * Who is signed in, from a login cookie whose signature has been CHECKED.
 *
 * Never use getSession().user to decide access: it returns whatever the cookie says, so
 * anyone can write one. getClaims verifies the token against the project's public key
 * (kept in memory, so normally no network call) and checks that it hasn't expired.
 * Passing the token explicitly means it never refreshes or clears the session;
 * middleware does the refreshing.
 */
export const getVerifiedUser = cache(async (): Promise<VerifiedUser | null> => {
  const supabase = await createClient();
  if (!supabase) return null;
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) return null;
  try {
    const { data, error } = await supabase.auth.getClaims(session.access_token);
    const c = data?.claims;
    if (error || !c?.sub || c.role !== "authenticated") return null;
    return {
      id: c.sub,
      email: typeof c.email === "string" ? c.email : null,
      aal: typeof c.aal === "string" ? c.aal : null,
      sessionId: typeof c.session_id === "string" ? c.session_id : null,
    };
  } catch {
    return null;
  }
});
