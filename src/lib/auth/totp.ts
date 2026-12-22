/**
 * Two-factor codes (TOTP, RFC 6238): the 6-digit, 30-second codes authenticator apps show,
 * with HMAC-SHA1 as they all use. Pure (Node crypto only), so the app, scripts and tests share it.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const TOTP_PERIOD_SECONDS = 30;

/** Base32 (RFC 4648) without padding, the way authenticator apps show keys. */
export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

/** Reads a base32 key, ignoring case, spaces and "=" padding. Throws on other characters. */
export function base32Decode(text: string): Buffer {
  const clean = text.toUpperCase().replace(/[\s=]/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const n = ALPHABET.indexOf(ch);
    if (n < 0) throw new Error("Not a valid authenticator key");
    value = (value << 5) | n;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** A new random key: 20 bytes (160 bits, as RFC 4226 recommends), 32 base32 characters. */
export function newTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

/** The 30-second time step a moment falls in. */
export function stepAt(ms: number): number {
  return Math.floor(ms / 1000 / TOTP_PERIOD_SECONDS);
}

/** The code for one time step. */
export function codeAt(secret: string, step: number, digits = 6): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const h = createHmac("sha1", base32Decode(secret)).update(counter).digest();
  const offset = h[h.length - 1]! & 0x0f;
  const binary =
    ((h[offset]! & 0x7f) << 24) | (h[offset + 1]! << 16) | (h[offset + 2]! << 8) | h[offset + 3]!;
  return String(binary % 10 ** digits).padStart(digits, "0");
}

/**
 * The time step a typed code belongs to, or null. A code from one step either side of now
 * counts (a phone or server clock a few seconds off still works). A step at or before
 * `lastUsedStep` doesn't: each code works once.
 */
export function matchCode(
  secret: string,
  typed: string,
  opts: { now?: number; lastUsedStep?: number | null; window?: number } = {},
): number | null {
  const code = typed.replace(/\s/g, "");
  if (!/^\d{6}$/.test(code)) return null;
  const now = stepAt(opts.now ?? Date.now());
  const window = opts.window ?? 1;
  const last = opts.lastUsedStep ?? null;
  let found: number | null = null;
  // Check every step, so the time taken doesn't hint at which one matched.
  for (let step = now - window; step <= now + window; step++) {
    const same = timingSafeEqual(Buffer.from(codeAt(secret, step)), Buffer.from(code));
    if (same && (last === null || step > last) && found === null) found = step;
  }
  return found;
}

/** The link a QR code carries: authenticator apps read the key, account and issuer from it. */
export function otpauthUrl(secret: string, account: string, issuer = "PixDesk"): string {
  const label = encodeURIComponent(`${issuer}:${account}`);
  const params = new URLSearchParams({
    secret,
    issuer,
    algorithm: "SHA1",
    digits: "6",
    period: String(TOTP_PERIOD_SECONDS),
  });
  return `otpauth://totp/${label}?${params}`;
}
