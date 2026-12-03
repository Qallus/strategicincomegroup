import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { knownBot } from "@/lib/analytics/bots";
import { OWNER_EMAILS } from "@/lib/auth/owners";
import { checkClientAccess, deniedPath } from "@/lib/client/access";
import { VIEW_ROLE_COOKIE, previewMaySend, viewedRole } from "@/lib/auth/view-role";
import { canOpenDashboardPath } from "@/lib/rbac/route-access";
import { ROLES, type AppRole } from "@/lib/rbac/roles";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

// Pages worth counting when an AI crawler / search bot fetches them. Everything
// else (API, dashboard, framework assets, files) is skipped with one regex test.
const BOT_SKIP = /^\/(api|_next|dashboard|client|client-invite|client-preview|website-preview|auth|oauth|login|accept-invite|reset-password|two-factor|access-restricted)(\/|$)/;
const FILE_EXT = /\.[a-z0-9]{2,5}$/i;
const BOT_FILES = new Set(["/robots.txt", "/sitemap.xml", "/llms.txt"]);

/**
 * Count AI crawler / search bot page hits (analytics_bot_hits). Fire-and-forget via
 * waitUntil, so it never delays or breaks the response. No visitor data is involved.
 */
function logBotHit(request: NextRequest, event: NextFetchEvent) {
  try {
    if (request.method !== "GET" && request.method !== "HEAD") return;
    const ua = request.headers.get("user-agent");
    if (!ua) return;
    const path = request.nextUrl.pathname;
    if (BOT_SKIP.test(path) || (FILE_EXT.test(path) && !BOT_FILES.has(path))) return;
    if (!knownBot(ua)) return;
    const origin = process.env.ANALYTICS_INTERNAL_ORIGIN || request.nextUrl.origin;
    event.waitUntil(
      fetch(`${origin}/api/t/bot`, {
        method: "POST",
        headers: { "content-type": "application/json", "user-agent": ua, "x-sig-bot-ua": ua },
        body: JSON.stringify({ path }),
      })
        .then(() => undefined)
        .catch(() => undefined),
    );
  } catch {
    /* analytics must never affect the request */
  }
}

/** Active role for a verified login, or null. Mirrors getCurrentProfile (lib/auth/server.ts). */
async function dashboardAccess(userId: string, email: string | null): Promise<{ id: string; role: string } | null> {
  const db = createSupabaseAdminClient();
  const mail = (email ?? "").trim().toLowerCase();
  const byId = await db.from("profiles").select("id,email,role,status").or(`id.eq.${userId},auth_user_id.eq.${userId}`).maybeSingle();
  if (byId.error) throw byId.error;
  let profile = byId.data;
  if (!profile && mail) {
    const byEmail = await db.from("profiles").select("id,email,role,status").eq("email", mail).maybeSingle();
    if (byEmail.error) throw byEmail.error;
    profile = byEmail.data;
  }
  if (OWNER_EMAILS.has(mail) || OWNER_EMAILS.has((profile?.email ?? "").trim().toLowerCase())) return { id: profile?.id ?? userId, role: ROLES.SUPER_ADMIN };
  return profile?.status === "active" ? { id: profile.id, role: profile.role } : null;
}

export async function middleware(request: NextRequest, event: NextFetchEvent) {
  logBotHit(request, event);

  let supabaseResponse = NextResponse.next({ request });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !key) return supabaseResponse;

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        // Mirror onto the inbound request (so downstream Server Components read the
        // fresh token) and onto the response (so the browser receives every chunk).
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options)
        );
      },
    },
  });

  // Keep the session token fresh. getSession() refreshes an expired token and writes the
  // rotated cookies to the response, without a live call that could log someone out on a
  // network blip. What it returns is NOT proof of who someone is (it is just the cookie).
  const { data: { session } } = await supabase.auth.getSession();

  // "View as" is look only: refuse anything that would save or send.
  const viewCookie = request.cookies.get(VIEW_ROLE_COOKIE)?.value;
  if (viewCookie && !["GET", "HEAD", "OPTIONS"].includes(request.method) && !previewMaySend(request.nextUrl.pathname)) {
    const token = session?.access_token;
    const claims = token ? (await supabase.auth.getClaims(token).catch(() => null))?.data?.claims : null;
    const access = claims?.sub ? await dashboardAccess(claims.sub, typeof claims.email === "string" ? claims.email : null).catch(() => undefined) : null;
    // Can't tell who it is (lookup failed, or the login ran out): refuse, since the cookie says this is a preview.
    const open = /^\/api\/(public|booking|events|client-invite|webhooks|mcp)(\/|$)/.test(request.nextUrl.pathname);
    if (access === undefined || (!access && !claims && !open && request.nextUrl.pathname.startsWith("/api/")) || (access && viewedRole({ id: access.id, role: access.role as AppRole }, viewCookie) !== access.role)) {
      return NextResponse.json({ error: "Preview mode: saving is off. Switch back to Super Admin first." }, { status: 403 });
    }
  }

  // Dashboard pages: decide access here, before the page can run. Nothing clears cookies.
  let path: string;
  try {
    path = decodeURIComponent(request.nextUrl.pathname);
  } catch {
    return new NextResponse("Bad request", { status: 400 });
  }
  const isClientPath = path === "/client" || path.startsWith("/client/");
  if (isClientPath || path === "/dashboard" || path.startsWith("/dashboard/")) {
    const go = (to: string) => {
      const res = NextResponse.redirect(new URL(to, request.nextUrl));
      supabaseResponse.cookies.getAll().forEach((c) => res.cookies.set(c));
      res.headers.set("cache-control", "no-store");
      return res;
    };
    const token = session?.access_token;
    const claims = token ? (await supabase.auth.getClaims(token).catch(() => null))?.data?.claims : null;
    if (!claims?.sub || claims.role !== "authenticated") {
      return go(`/login?next=${encodeURIComponent(path)}`);
    }
    try {
      if (isClientPath) {
        const access = await checkClientAccess({
          id: claims.sub,
          aal: typeof claims.aal === "string" ? claims.aal : null,
          sessionId: typeof claims.session_id === "string" ? claims.session_id : null,
        });
        if (!access.ok) return go(deniedPath(access.reason, path));
        if (!access.client.termsCurrent && path !== "/client/welcome") return go("/client/welcome");
        supabaseResponse.headers.set("cache-control", "private, no-store");
        return supabaseResponse;
      }
      const access = await dashboardAccess(claims.sub, typeof claims.email === "string" ? claims.email : null);
      if (access?.role === ROLES.CLIENT) return go("/client");
      const role = access && viewedRole({ id: access.id, role: access.role as AppRole }, viewCookie);
      // While viewing as another role, stay inside the dashboard so the way back is always on screen.
      if (!role || !canOpenDashboardPath(role, path)) return go(access && role !== access.role ? "/dashboard" : "/access-restricted");
    } catch {
      return new NextResponse("This page is temporarily unavailable. Please refresh in a moment.", { status: 503, headers: { "retry-after": "5" } });
    }
  }

  // IMPORTANT: return supabaseResponse unchanged so any refreshed Set-Cookie headers
  // reach the browser. Returning a different response object drops those cookies and
  // silently logs the user out.
  return supabaseResponse;
}

export const config = {
  runtime: "nodejs",
  matcher: [
    "/dashboard/:path*",
    "/client/:path*",
    // `.well-known/workflow` is excluded deliberately, not for performance. The
    // eve/Workflow worker delivers orchestration and step invocations to
    // /.well-known/workflow/v1/flow over loopback, and @workflow/world-postgres
    // is explicit: "Do not gate these paths in framework middleware... a handler
    // that consumes the internal request body breaks execution." Running this
    // middleware over them would do exactly that. That route is protected at the
    // ingress instead, where blocking external traffic costs nothing because
    // loopback delivery never traverses it.
    // The three client upload routes are excluded too: Next can lose the start of a body that
    // passes through Node middleware, which broke larger files. Each one checks the login,
    // two-step login and account itself (requireClient) and refuses staff.
    "/((?!api/client/(?:documents|messages|photo)$|_next/static|_next/image|favicon.ico|favicon.svg|\\.well-known/workflow|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
