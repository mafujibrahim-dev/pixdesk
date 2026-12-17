import type { SupabaseClient, User } from "@supabase/supabase-js";
import { isAllowedEmail } from "./allowlist";

/**
 * Where a request should go, given the session state.
 * - "login": not signed in
 * - "not-allowed": signed in with an email that is not on the allowlist
 * - "setup-2fa": allowed, but no verified TOTP factor yet
 * - "mfa": allowed, has a factor, but this session hasn't passed the 2FA step (aal1)
 * - "ok": allowed and at aal2
 */
export type AccessState = "login" | "not-allowed" | "setup-2fa" | "mfa" | "ok";

export function resolveAccess(input: {
  user: Pick<User, "email" | "factors"> | null;
  allowedEmail: string | undefined;
  currentLevel: string | null | undefined;
}): AccessState {
  const { user, allowedEmail, currentLevel } = input;
  if (!user) return "login";
  if (!isAllowedEmail(user.email, allowedEmail)) return "not-allowed";
  const hasVerifiedTotp = (user.factors ?? []).some(
    (f) => f.factor_type === "totp" && f.status === "verified",
  );
  if (!hasVerifiedTotp) return "setup-2fa";
  if (currentLevel !== "aal2") return "mfa";
  return "ok";
}

/** Reads the session and returns the access state plus the user. */
export async function getAccess(
  supabase: SupabaseClient,
  allowedEmail: string | undefined,
): Promise<{ state: AccessState; user: User | null }> {
  // getUser() validates the JWT with Supabase Auth; never trust getSession() alone on the server.
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { state: "login", user: null };

  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  return {
    state: resolveAccess({ user, allowedEmail, currentLevel: aal?.currentLevel }),
    user,
  };
}

export const ACCESS_ROUTES: Record<Exclude<AccessState, "ok">, string> = {
  login: "/login",
  "not-allowed": "/not-allowed",
  "setup-2fa": "/setup-2fa",
  mfa: "/login/mfa",
};
