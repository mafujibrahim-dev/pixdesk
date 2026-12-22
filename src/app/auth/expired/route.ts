import { NextResponse, type NextRequest } from "next/server";
import { ACCESS_ROUTES } from "@/lib/auth/access";
import { clearSessionCookie, currentSession } from "@/server/auth";

/**
 * A cookie whose session is gone (signed out elsewhere, expired, removed): clear it and start
 * at the login. Server pages can't change cookies, so requireOwner() sends you here.
 *
 * Only a dead cookie is cleared. A page rendered with an older cookie (another tab, or the
 * sign-in step that just replaced it) can send you here while the browser already holds a
 * working one: then this goes on to the right page instead of signing you out.
 */
export async function GET(request: NextRequest) {
  const cur = await currentSession();
  if (cur) {
    const to = cur.session.stage === "ok" ? "/dashboard" : ACCESS_ROUTES[cur.session.stage];
    return NextResponse.redirect(new URL(to, request.url), { status: 303 });
  }
  await clearSessionCookie();
  return NextResponse.redirect(new URL("/login", request.url), { status: 303 });
}
