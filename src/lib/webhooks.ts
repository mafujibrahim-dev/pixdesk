import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export * from "./webhook-events";

/* Signing: like Stripe. Header "PixDesk-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256>". */

export const SIGNATURE_HEADER = "PixDesk-Signature";

export function newWebhookSecret(): string {
  return `whsec_${randomBytes(32).toString("base64url")}`;
}

export function signature(secret: string, timestamp: number, body: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${body}`, "utf8").digest("hex");
}

export function signatureHeader(secret: string, timestamp: number, body: string): string {
  return `t=${timestamp},v1=${signature(secret, timestamp, body)}`;
}

/**
 * Checks a received webhook (what your n8n Code node does). Rejects anything older or newer than
 * `toleranceSec` so a captured request can't be replayed later.
 */
export function verifySignature(
  header: string | null | undefined,
  body: string,
  secret: string,
  nowSec = Math.floor(Date.now() / 1000),
  toleranceSec = 300,
): boolean {
  if (!header) return false;
  const parts = Object.fromEntries(
    header.split(",").map((p) => {
      const i = p.indexOf("=");
      return [p.slice(0, i).trim(), p.slice(i + 1).trim()];
    }),
  );
  const t = Number(parts.t);
  if (!Number.isInteger(t) || Math.abs(nowSec - t) > toleranceSec) return false;
  const expected = Buffer.from(signature(secret, t, body), "hex");
  const given = Buffer.from(String(parts.v1 ?? ""), "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/* Delivery: up to 6 attempts. After failed attempt n, wait RETRY_DELAYS[n - 1]. */

export const RETRY_DELAYS_SEC = [60, 5 * 60, 30 * 60, 2 * 3600, 12 * 3600] as const;
export const MAX_ATTEMPTS = RETRY_DELAYS_SEC.length + 1;
/** An endpoint failing this long is paused (and you're told). */
export const PAUSE_AFTER_MS = 24 * 3600 * 1000;

export function nextRetry(attemptsMade: number, now: Date): Date | null {
  const delay = RETRY_DELAYS_SEC[attemptsMade - 1];
  return delay === undefined ? null : new Date(now.getTime() + delay * 1000);
}

export const isSuccess = (status: number) => status >= 200 && status < 300;

/**
 * Where webhooks may go: https anywhere; plain http only to this computer while developing
 * (so tests and a local n8n work). Returns the reason when not allowed.
 */
export function webhookUrlProblem(raw: string, production: boolean): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return "not_url";
  }
  if (url.username || url.password) return "credentials";
  if (url.protocol === "https:") return null;
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol === "http:" && local && !production) return null;
  return "https";
}
