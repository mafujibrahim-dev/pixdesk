/**
 * Vault encryption: AES-256-GCM with Node's built-in crypto. Pure (the key is passed in), so
 * the app, the tests and `scripts/vault-rotate.ts` share it.
 *
 * Stored form: "v<version>.<nonce>.<ciphertext+tag>", base64url. Every value gets a fresh
 * 12-byte nonce. The AAD binds a value to its row and field ("<entry id>:secret"), so a
 * ciphertext copied onto another row or field fails to decrypt.
 */
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

export type VaultKey = { version: number; key: Buffer };

/** Parses a base64/base64url 32-byte key. Throws a message that never contains the key. */
export function parseVaultKey(raw: string | undefined, version = 1): VaultKey {
  const text = (raw ?? "").trim();
  const key = Buffer.from(text.replace(/-/g, "+").replace(/_/g, "/"), "base64");
  if (!text || key.length !== 32) throw new Error("VAULT_KEY must be 32 random bytes in base64");
  if (!Number.isInteger(version) || version < 1)
    throw new Error("VAULT_KEY_VERSION must be 1 or more");
  return { version, key };
}

export function newVaultKey(): string {
  return randomBytes(32).toString("base64url");
}

export const aadFor = (entryId: string, field: "secret" | "notes") => `${entryId}:${field}`;

export function encrypt(plain: string, k: VaultKey, aad: string): string {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", k.key, nonce);
  cipher.setAAD(Buffer.from(aad));
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final(), cipher.getAuthTag()]);
  return `v${k.version}.${nonce.toString("base64url")}.${body.toString("base64url")}`;
}

/** The key version a stored value was written with, or null if it isn't one of ours. */
export function versionOf(stored: string): number | null {
  const m = /^v(\d+)\./.exec(stored);
  return m ? Number(m[1]) : null;
}

/** Decrypts with whichever of `keys` matches the stored version. Throws on any mismatch. */
export function decrypt(stored: string, keys: VaultKey[], aad: string): string {
  const [v, nonceText, bodyText] = stored.split(".");
  const version = versionOf(stored);
  const k = keys.find((x) => x.version === version);
  if (!k || !v || !nonceText || !bodyText)
    throw new Error("Vault value can't be read with this key");
  const nonce = Buffer.from(nonceText, "base64url");
  const body = Buffer.from(bodyText, "base64url");
  if (nonce.length !== 12 || body.length < 16) throw new Error("Vault value is damaged");
  const decipher = createDecipheriv("aes-256-gcm", k.key, nonce);
  decipher.setAAD(Buffer.from(aad));
  decipher.setAuthTag(body.subarray(body.length - 16));
  return Buffer.concat([
    decipher.update(body.subarray(0, body.length - 16)),
    decipher.final(),
  ]).toString("utf8");
}

/**
 * The "vault unlocked" cookie: "<owner id>.<expiry ms>.<hmac>". The HMAC key is derived from
 * the vault key, so the cookie can't be forged without it.
 */
function unlockMac(k: VaultKey, payload: string) {
  const macKey = createHmac("sha256", k.key).update("pixdesk vault unlock").digest();
  return createHmac("sha256", macKey).update(payload).digest("base64url");
}

export function signUnlock(ownerId: string, until: number, k: VaultKey): string {
  const payload = `${ownerId}.${until}`;
  return `${payload}.${unlockMac(k, payload)}`;
}

/** Expiry (ms) if the cookie is genuine, for this owner and not expired; otherwise null. */
export function readUnlock(
  value: string | undefined,
  ownerId: string,
  k: VaultKey,
  now = Date.now(),
) {
  if (!value) return null;
  const [owner, untilText, mac] = value.split(".");
  if (!owner || !untilText || !mac || owner !== ownerId) return null;
  const expected = Buffer.from(unlockMac(k, `${owner}.${untilText}`));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  const until = Number(untilText);
  return Number.isFinite(until) && until > now ? until : null;
}
