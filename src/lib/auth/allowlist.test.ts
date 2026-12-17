import { describe, expect, it } from "vitest";
import { isAllowedEmail } from "./allowlist";
import { resolveAccess } from "./access";

const OWNER = "owner@example.com";

describe("isAllowedEmail", () => {
  it("allows only the configured email, ignoring case and spaces", () => {
    expect(isAllowedEmail("owner@example.com", OWNER)).toBe(true);
    expect(isAllowedEmail("  Owner@Example.COM ", OWNER)).toBe(true);
  });

  it("rejects every other email", () => {
    expect(isAllowedEmail("someone@example.com", OWNER)).toBe(false);
    expect(isAllowedEmail("owner@example.com.evil.io", OWNER)).toBe(false);
    expect(isAllowedEmail("xowner@example.com", OWNER)).toBe(false);
  });

  it("locks everyone out when the allowlist is missing", () => {
    expect(isAllowedEmail("owner@example.com", undefined)).toBe(false);
    expect(isAllowedEmail("owner@example.com", "")).toBe(false);
    expect(isAllowedEmail("", "")).toBe(false);
    expect(isAllowedEmail(null, OWNER)).toBe(false);
  });
});

describe("resolveAccess", () => {
  const verified = [{ factor_type: "totp", status: "verified" }] as never;
  const unverified = [{ factor_type: "totp", status: "unverified" }] as never;

  it("sends signed-out visitors to login", () => {
    expect(resolveAccess({ user: null, allowedEmail: OWNER, currentLevel: null })).toBe("login");
  });

  it("blocks any other account even with 2FA done", () => {
    expect(
      resolveAccess({
        user: { email: "other@example.com", factors: verified },
        allowedEmail: OWNER,
        currentLevel: "aal2",
      }),
    ).toBe("not-allowed");
  });

  it("requires 2FA setup when no verified factor exists", () => {
    expect(
      resolveAccess({
        user: { email: OWNER, factors: [] },
        allowedEmail: OWNER,
        currentLevel: "aal1",
      }),
    ).toBe("setup-2fa");
    expect(
      resolveAccess({
        user: { email: OWNER, factors: unverified },
        allowedEmail: OWNER,
        currentLevel: "aal1",
      }),
    ).toBe("setup-2fa");
  });

  it("requires the 2FA code when the session is only aal1", () => {
    expect(
      resolveAccess({
        user: { email: OWNER, factors: verified },
        allowedEmail: OWNER,
        currentLevel: "aal1",
      }),
    ).toBe("mfa");
  });

  it("lets the owner in at aal2", () => {
    expect(
      resolveAccess({
        user: { email: OWNER, factors: verified },
        allowedEmail: OWNER,
        currentLevel: "aal2",
      }),
    ).toBe("ok");
  });
});
