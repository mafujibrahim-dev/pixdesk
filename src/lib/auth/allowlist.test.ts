import { describe, expect, it } from "vitest";
import { isAllowedEmail } from "./allowlist";
import { mayVisit, resolveAccess } from "./access";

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
  it("sends visitors without a valid cookie to login", () => {
    expect(resolveAccess(null)).toBe("login");
  });

  it("follows the stage the cookie carries", () => {
    expect(resolveAccess({ stage: "mfa" })).toBe("mfa");
    expect(resolveAccess({ stage: "setup-2fa" })).toBe("setup-2fa");
    expect(resolveAccess({ stage: "ok" })).toBe("ok");
  });
});

describe("mayVisit", () => {
  it("keeps a half-finished sign-in on its own page", () => {
    expect(mayVisit("mfa", "/login/mfa")).toBe(true);
    expect(mayVisit("mfa", "/dashboard")).toBe(false);
    expect(mayVisit("setup-2fa", "/login/mfa")).toBe(false);
    expect(mayVisit("login", "/settings")).toBe(false);
  });

  it("keeps a signed-in session off the sign-in pages", () => {
    expect(mayVisit("ok", "/dashboard")).toBe(true);
    expect(mayVisit("ok", "/login")).toBe(false);
    expect(mayVisit("ok", "/setup-2fa")).toBe(false);
  });
});
