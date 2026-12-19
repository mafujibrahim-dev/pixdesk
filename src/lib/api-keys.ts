import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export * from "./api-scopes";

/**
 * Personal API keys: "pdk_" + 32 random bytes in base64url (43 characters). The database keeps
 * only the SHA-256 hash (the key has 256 bits of randomness, so a fast hash is safe) and the
 * first 12 characters as a label.
 */
export const KEY_PREFIX = "pdk_";
const KEY_PATTERN = /^pdk_[A-Za-z0-9_-]{43}$/;

export function newApiKey(): { key: string; prefix: string; hash: string } {
  const key = KEY_PREFIX + randomBytes(32).toString("base64url");
  return { key, prefix: keyPrefix(key), hash: hashApiKey(key) };
}

export function keyPrefix(key: string): string {
  return key.slice(0, 12);
}

export function hashApiKey(key: string): string {
  return createHash("sha256").update(key, "utf8").digest("hex");
}

export function looksLikeApiKey(value: string): boolean {
  return KEY_PATTERN.test(value);
}

/** The key from an "Authorization: Bearer pdk_…" header, or null. */
export function bearerKey(header: string | null): string | null {
  if (!header) return null;
  const m = /^Bearer\s+(\S+)\s*$/i.exec(header);
  return m && looksLikeApiKey(m[1]!) ? m[1]! : null;
}

/** Constant-time comparison of two hex hashes of the same length. */
export function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a, "hex");
  const y = Buffer.from(b, "hex");
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}

export type KeyState = "active" | "revoked" | "expired";

export function keyState(
  k: { revokedAt: Date | null; expiresAt: Date | null },
  now: Date = new Date(),
): KeyState {
  if (k.revokedAt) return "revoked";
  if (k.expiresAt && k.expiresAt <= now) return "expired";
  return "active";
}
