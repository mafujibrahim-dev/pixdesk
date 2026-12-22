import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { publicEnv } from "@/lib/env";

/*
 * The sign-in forms post straight to route handlers (/auth/login, /auth/code), which answer with
 * a 303 redirect: one plain page load per step, no client router, and the forms work before
 * any JavaScript has loaded. (Server-action redirects plus a cookie change made Next refresh the
 * route, and a click during that refresh got stuck: e2e smoke, sidebar right after sign-in.)
 */

/** Only forms on this site may post here (server actions check this for themselves; these don't). */
export function sameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true; // Not sent by every browser for same-origin posts; SameSite covers it.
  let host: string;
  try {
    host = new URL(origin).host;
  } catch {
    return false;
  }
  const allowed = new Set(
    [
      request.headers.get("host"),
      request.headers.get("x-forwarded-host"),
      new URL(publicEnv.NEXT_PUBLIC_APP_URL).host,
    ].filter(Boolean),
  );
  return allowed.has(host);
}

/** A 303 to a path on this site, with query values. */
export function goTo(request: NextRequest, path: string, query: Record<string, string> = {}) {
  const url = new URL(path, request.url);
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  return NextResponse.redirect(url, { status: 303 });
}

export function clientIp(request: NextRequest) {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "local"
  );
}
