/**
 * The session cookie: "<token>.<stage>.<expires ms>.<signature>". The token is random (the
 * database keeps only its SHA-256); the signature (HMAC-SHA256, key derived from VAULT_KEY) lets
 * the middleware route a request without a database call. The database check in
 * requireOwner() is what really decides (a signed-out session is refused there at once).
 *
 * Web Crypto only, so it runs in the middleware as well as in Node.
 */

export const SESSION_COOKIE = "pixdesk_session";
/** A signed-in device stays signed in this long after its last use. */
export const SESSION_DAYS = 30;
/** Between the password and the code. */
export const PENDING_MINUTES = 10;

export type SessionStage = "mfa" | "setup-2fa" | "ok";
const STAGES: readonly SessionStage[] = ["mfa", "setup-2fa", "ok"];

export type SessionCookie = { token: string; stage: SessionStage; expires: number };

const text = new TextEncoder();

function toBase64Url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  const b64 = value.trim().replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const keys = new Map<string, Promise<CryptoKey>>();

/** The signing key for session cookies, derived from VAULT_KEY with its own label. */
export function sessionKey(vaultKey: string): Promise<CryptoKey> {
  let key = keys.get(vaultKey);
  if (!key) {
    key = (async () => {
      const raw = fromBase64(vaultKey);
      if (raw.length !== 32) throw new Error("VAULT_KEY must be 32 random bytes in base64");
      const base = await crypto.subtle.importKey(
        "raw",
        raw,
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign"],
      );
      const derived = await crypto.subtle.sign("HMAC", base, text.encode("pixdesk session cookie"));
      return crypto.subtle.importKey("raw", derived, { name: "HMAC", hash: "SHA-256" }, false, [
        "sign",
        "verify",
      ]);
    })();
    keys.set(vaultKey, key);
  }
  return key;
}

/** 32 random bytes, base64url. */
export function newSessionToken(): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

/** What the database stores for a token: its SHA-256 in hex. */
export async function tokenHash(token: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", text.encode(token)));
  return [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function signSession(value: SessionCookie, key: CryptoKey): Promise<string> {
  const payload = `${value.token}.${value.stage}.${value.expires}`;
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, text.encode(payload)));
  return `${payload}.${toBase64Url(mac)}`;
}

/** The cookie's contents if it is genuine and not expired; otherwise null. */
export async function readSession(
  cookie: string | undefined,
  key: CryptoKey,
  now = Date.now(),
): Promise<SessionCookie | null> {
  if (!cookie || cookie.length > 300) return null;
  const parts = cookie.split(".");
  if (parts.length !== 4) return null;
  const [token, stage, expiresText, mac] = parts as [string, string, string, string];
  if (!/^[A-Za-z0-9_-]{43}$/.test(token) || !STAGES.includes(stage as SessionStage)) return null;
  if (!/^\d{13}$/.test(expiresText) || !/^[A-Za-z0-9_-]{43}$/.test(mac)) return null;
  // verify() compares in constant time.
  const genuine = await crypto.subtle.verify(
    "HMAC",
    key,
    fromBase64(mac),
    text.encode(`${token}.${stage}.${expiresText}`),
  );
  const expires = Number(expiresText);
  if (!genuine || expires <= now) return null;
  return { token, stage: stage as SessionStage, expires };
}

/** When a cookie at this stage, issued now, stops working. */
export function expiresFor(stage: SessionStage, now = Date.now()): number {
  return now + (stage === "ok" ? SESSION_DAYS * 86_400_000 : PENDING_MINUTES * 60_000);
}
