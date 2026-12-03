import { NextResponse } from "next/server";
import { getVerifiedUser } from "@/lib/auth/claims";
import { checkClientAccess } from "@/lib/client/access";
import { createClient } from "@/lib/supabase/server";

// Ends a client login that has been idle too long. It only signs out when the server agrees,
// because a stray prefetch of this address must never log someone out.
export async function GET() {
  const user = await getVerifiedUser();
  if (user) {
    const access = await checkClientAccess(user);
    if (!access.ok && access.reason === "idle") await (await createClient())?.auth.signOut({ scope: "local" });
  }
  const origin = process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_SITE_URL || "https://app.strategicincomegroup.com";
  const message = "You were signed out. Please sign in again.";
  return NextResponse.redirect(new URL(`/login?next=/client&message=${encodeURIComponent(message)}`, origin), { headers: { "cache-control": "no-store" } });
}
