import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { ACCESS_ROUTES, getAccess, type AccessState } from "@/lib/auth/access";

/** Pages each access state may see. Everything else redirects to that state's page. */
const ALLOWED_PATHS: Record<AccessState, (path: string) => boolean> = {
  login: (p) => p === "/login",
  "not-allowed": (p) => p === "/not-allowed",
  "setup-2fa": (p) => p === "/setup-2fa",
  mfa: (p) => p === "/login/mfa",
  ok: (p) => !["/login", "/login/mfa", "/setup-2fa", "/not-allowed"].includes(p),
};

/**
 * Machine endpoints check their own credentials (API key, link token, Telegram secret, cron
 * secret) and answer in JSON, so they skip the session check. src/lib/api-guard.test.ts fails if
 * a route under src/app/api doesn't call one of those checks.
 */
const SELF_AUTH_PREFIX = "/api/";

export async function middleware(request: NextRequest) {
  if (request.nextUrl.pathname.startsWith(SELF_AUTH_PREFIX)) return NextResponse.next();

  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
          response = NextResponse.next({ request });
          for (const { name, value, options } of cookiesToSet) {
            response.cookies.set(name, value, options);
          }
        },
      },
    },
  );

  const path = request.nextUrl.pathname;
  // Sign-out must always work, whatever the state.
  if (path === "/auth/signout") return response;

  const { state } = await getAccess(supabase, process.env.ALLOWED_EMAIL);

  if (ALLOWED_PATHS[state](path)) return response;

  const url = request.nextUrl.clone();
  url.search = "";
  url.pathname = state === "ok" ? "/dashboard" : ACCESS_ROUTES[state];
  const redirect = NextResponse.redirect(url);
  // Carry refreshed auth cookies over to the redirect.
  for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
  return redirect;
}

export const config = {
  // Run on every page except static files, images, app icons, the service worker and the
  // offline page (the browser fetches those without a session).
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|icons/|icon$|apple-icon|sw\\.js|offline\\.html|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
