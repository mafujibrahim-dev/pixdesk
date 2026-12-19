import { describe, expect, it } from "vitest";
import {
  bearerKey,
  hashApiKey,
  hasScope,
  keyState,
  looksLikeApiKey,
  newApiKey,
  normalizeScopes,
  sameHash,
} from "./api-keys";

describe("API keys", () => {
  it("makes random keys with a matching prefix and hash", () => {
    const a = newApiKey();
    const b = newApiKey();
    expect(a.key).toMatch(/^pdk_[A-Za-z0-9_-]{43}$/);
    expect(a.key).not.toBe(b.key);
    expect(a.prefix).toBe(a.key.slice(0, 12));
    expect(a.hash).toBe(hashApiKey(a.key));
    expect(a.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(a.hash).not.toContain(a.key.slice(4));
  });

  it("reads only well-formed bearer keys", () => {
    const { key } = newApiKey();
    expect(bearerKey(`Bearer ${key}`)).toBe(key);
    expect(bearerKey(`bearer ${key} `)).toBe(key);
    expect(bearerKey(key)).toBeNull();
    expect(bearerKey("Bearer pdk_short")).toBeNull();
    expect(bearerKey(`Basic ${key}`)).toBeNull();
    expect(bearerKey(null)).toBeNull();
    expect(looksLikeApiKey(`${key}x`)).toBe(false);
  });

  it("checks scopes: write includes read", () => {
    const scopes = ["tasks:write", "payments:read"];
    expect(hasScope(scopes, "tasks", "read")).toBe(true);
    expect(hasScope(scopes, "tasks", "write")).toBe(true);
    expect(hasScope(scopes, "payments", "read")).toBe(true);
    expect(hasScope(scopes, "payments", "write")).toBe(false);
    expect(hasScope(scopes, "clients", "read")).toBe(false);
    expect(hasScope([], "clients", "read")).toBe(false);
  });

  it("normalizes scopes", () => {
    expect(normalizeScopes(["tasks:read", "tasks:write", "vault:read", "clients:read"])).toEqual([
      "clients:read",
      "tasks:write",
    ]);
  });

  it("compares hashes safely", () => {
    const h = hashApiKey("pdk_x");
    expect(sameHash(h, hashApiKey("pdk_x"))).toBe(true);
    expect(sameHash(h, hashApiKey("pdk_y"))).toBe(false);
    expect(sameHash(h, "")).toBe(false);
  });

  it("knows when a key is revoked or expired", () => {
    const now = new Date("2026-12-19T00:00:00Z");
    expect(keyState({ revokedAt: null, expiresAt: null }, now)).toBe("active");
    expect(keyState({ revokedAt: null, expiresAt: new Date("2026-12-18T00:00:00Z") }, now)).toBe(
      "expired",
    );
    expect(keyState({ revokedAt: now, expiresAt: null }, now)).toBe("revoked");
  });
});
