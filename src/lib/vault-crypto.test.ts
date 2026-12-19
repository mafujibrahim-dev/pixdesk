import { describe, expect, it } from "vitest";
import {
  aadFor,
  decrypt,
  encrypt,
  newVaultKey,
  parseVaultKey,
  readUnlock,
  signUnlock,
  versionOf,
} from "./vault-crypto";

const k1 = parseVaultKey(newVaultKey(), 1);
const k2 = parseVaultKey(newVaultKey(), 2);
const aad = aadFor("11111111-1111-1111-1111-111111111111", "secret");

describe("acceptance: vault secrets are encrypted (AES-256-GCM) and never stored in plain text", () => {
  it("round-trips and hides the value", () => {
    const stored = encrypt("stape-api-key-123", k1, aad);
    expect(stored).toMatch(/^v1\.[\w-]{16}\.[\w-]+$/);
    expect(stored).not.toContain("stape");
    expect(decrypt(stored, [k1], aad)).toBe("stape-api-key-123");
  });
  it("uses a fresh nonce each time", () => {
    expect(encrypt("same", k1, aad)).not.toBe(encrypt("same", k1, aad));
  });
  it("refuses a wrong key, another row or field, or a tampered value", () => {
    const stored = encrypt("secret", k1, aad);
    expect(() => decrypt(stored, [parseVaultKey(newVaultKey(), 1)], aad)).toThrow();
    expect(() =>
      decrypt(stored, [k1], aadFor("22222222-2222-2222-2222-222222222222", "secret")),
    ).toThrow();
    expect(() =>
      decrypt(stored, [k1], aadFor("11111111-1111-1111-1111-111111111111", "notes")),
    ).toThrow();
    // Change the second-to-last character to a different one (it carries tag bits).
    const at = stored.length - 2;
    const flipped = stored.slice(0, at) + (stored[at] === "A" ? "B" : "A") + stored.slice(at + 1);
    expect(flipped).not.toBe(stored);
    expect(() => decrypt(flipped, [k1], aad)).toThrow();
  });
  it("picks the key by version, for rotation", () => {
    const old = encrypt("x", k1, aad);
    expect(versionOf(old)).toBe(1);
    expect(decrypt(old, [k2, k1], aad)).toBe("x");
    expect(() => decrypt(old, [k2], aad)).toThrow();
    expect(versionOf(encrypt("x", k2, aad))).toBe(2);
  });
  it("handles unicode", () => {
    expect(decrypt(encrypt("পাসওয়ার্ড 🔑", k1, aad), [k1], aad)).toBe("পাসওয়ার্ড 🔑");
  });
  it("rejects malformed keys without echoing them", () => {
    expect(() => parseVaultKey("short")).toThrow(/32 random bytes/);
    expect(() => parseVaultKey(undefined)).toThrow();
    try {
      parseVaultKey("not-a-real-key-value");
    } catch (e) {
      expect(String(e)).not.toContain("not-a-real-key-value");
    }
  });
});

describe("unlock cookie", () => {
  it("is valid for its owner until expiry and can't be forged", () => {
    const now = 1_000_000;
    const c = signUnlock("owner-a", now + 300_000, k1);
    expect(readUnlock(c, "owner-a", k1, now)).toBe(now + 300_000);
    expect(readUnlock(c, "owner-b", k1, now)).toBeNull();
    expect(readUnlock(c, "owner-a", k1, now + 300_001)).toBeNull();
    expect(readUnlock(c, "owner-a", k2, now)).toBeNull();
    const longer = c.replace(String(now + 300_000), String(now + 9_000_000));
    expect(readUnlock(longer, "owner-a", k1, now)).toBeNull();
  });
});
