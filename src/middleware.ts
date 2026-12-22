import { NextResponse, type NextRequest } from "next/server";
import { ACCESS_ROUTES, ALWAYS_OPEN, mayVisit, resolveAccess } from "@/lib/auth/access";
import {
  expiresFor,
  readSession,
  SESSION_COOKIE,
  SESSION_DAYS,
  sessionKey,
  signSession,
} from "@/lib/auth/session-cookie";

/**
 * Machine endpoints check their own credentials (API key, link token, Telegram secret, cron
 * secret) and answer in JSON, so they skip the session check. src/lib/api-guard.test.ts fails if
 * a route under src/app/api doesn't call one of those checks.
 */
const SELF_AUTH_PREFIX = "/api/";

/**
 * Routes every page by the session cookie's stage. Only the signature and expiry are checked
 * here (no database call); requireOwner() checks the session itself.
 */
export async function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname;
  if (path.startsWith(SELF_AUTH_PREFIX) || ALWAYS_OPEN.includes(path)) return NextResponse.next();

  const vaultKey = process.env.VAULT_KEY;
  const key = vaultKey ? await sessionKey(vaultKey).catch(() => null) : null;
  const session = key ? await readSession(request.cookies.get(SESSION_COOKIE)?.value, key) : null;
  const state = resolveAccess(session);

  if (!mayVisit(state, path)) {
    const url = request.nextUrl.clone();
    url.search = "";
    url.pathname = state === "ok" ? "/dashboard" : ACCESS_ROUTES[state];
    return NextResponse.redirect(url);
  }

  const response = NextResponse.next();
  // Signed in for 30 days from the last visit: the cookie gets a new expiry once a day.
  if (
    key &&
    session?.stage === "ok" &&
    session.expires - Date.now() < (SESSION_DAYS - 1) * 86_400_000
  ) {
    const expires = expiresFor("ok");
    response.cookies.set(SESSION_COOKIE, await signSession({ ...session, expires }, key), {
      httpOnly: true,
      sameSite: "lax",
      secure: (process.env.NEXT_PUBLIC_APP_URL ?? "").startsWith("https://"),
      path: "/",
      expires: new Date(expires),
    });
  }
  return response;
}

export const config = {
  // Run on every page except static files, images, app icons, the service worker and the
  // offline page (the browser fetches those without a session).
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|release\\.json|icons/|icon$|apple-icon|sw\\.js|offline\\.html|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
