import type { SessionCookie } from "./session-cookie";

/**
 * Where a request should go, given the session cookie.
 * - "login": not signed in (no cookie, or one that's forged or expired)
 * - "setup-2fa": the password was right, but there's no authenticator yet
 * - "mfa": the password was right; the 6-digit code is next
 * - "ok": signed in
 * Other emails never get a session: the login refuses them before checking any password.
 */
export type AccessState = "login" | "setup-2fa" | "mfa" | "ok";

export function resolveAccess(session: Pick<SessionCookie, "stage"> | null): AccessState {
  return session ? session.stage : "login";
}

export const ACCESS_ROUTES: Record<Exclude<AccessState, "ok">, string> = {
  login: "/login",
  "setup-2fa": "/setup-2fa",
  mfa: "/login/mfa",
};

/** Sign-in pages: only reachable before the sign-in is finished. */
export const SIGN_IN_PATHS = ["/login", "/login/mfa", "/setup-2fa"];

/** Pages each access state may see. Everything else redirects to that state's page. */
export function mayVisit(state: AccessState, path: string): boolean {
  if (state === "ok") return !SIGN_IN_PATHS.includes(path);
  return path === ACCESS_ROUTES[state];
}

/**
 * Always reachable: the sign-in form posts (they check the session stage themselves), signing
 * out, and clearing a cookie the database no longer knows.
 */
export const ALWAYS_OPEN = ["/auth/login", "/auth/code", "/auth/signout", "/auth/expired"];
