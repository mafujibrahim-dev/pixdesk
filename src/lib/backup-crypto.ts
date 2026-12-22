/**
 * The off-site backup copy, encrypted with a key derived from VAULT_KEY (AES-256-GCM), so the
 * place it's kept (Telegram) can't read it. Pure: shared by the app and `pnpm db:restore`.
 *
 * Layout: "PDXB" · format 1 · key version (2 bytes) · 12-byte nonce · ciphertext · 16-byte tag.
 */
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";
import type { VaultKey } from "./vault-crypto";

const MAGIC = Buffer.from("PDXB");
const FORMAT = 1;
const AAD = Buffer.from("pixdesk backup file");
const HEADER = MAGIC.length + 1 + 2;

/** The file key: VAULT_KEY with its own label, so it differs from every other use of the key. */
function fileKey(k: VaultKey) {
  return createHmac("sha256", k.key).update("pixdesk backup file key").digest();
}

export function isSealedBackup(bytes: Uint8Array): boolean {
  return bytes.length > HEADER && Buffer.from(bytes.subarray(0, 4)).equals(MAGIC);
}

/** Encrypts a gzipped backup. */
export function sealBackup(gz: Uint8Array, k: VaultKey): Uint8Array {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", fileKey(k), nonce);
  cipher.setAAD(AAD);
  const head = Buffer.alloc(HEADER);
  MAGIC.copy(head, 0);
  head.writeUInt8(FORMAT, 4);
  head.writeUInt16BE(k.version, 5);
  const body = Buffer.concat([cipher.update(gz), cipher.final()]);
  return Buffer.concat([head, nonce, body, cipher.getAuthTag()]);
}

/** Decrypts with whichever key matches the file's key version. Throws if anything changed. */
export function openBackup(bytes: Uint8Array, keys: VaultKey[]): Uint8Array {
  const buf = Buffer.from(bytes);
  if (!isSealedBackup(buf) || buf.readUInt8(4) !== FORMAT) {
    throw new Error("This isn't an encrypted PixDesk backup.");
  }
  const version = buf.readUInt16BE(5);
  const k = keys.find((x) => x.version === version);
  if (!k)
    throw new Error(
      `This backup was encrypted with VAULT_KEY version ${version}, which isn't set.`,
    );
  if (buf.length < HEADER + 12 + 16) throw new Error("The encrypted backup is damaged.");
  const nonce = buf.subarray(HEADER, HEADER + 12);
  const tag = buf.subarray(buf.length - 16);
  const decipher = createDecipheriv("aes-256-gcm", fileKey(k), nonce);
  decipher.setAAD(AAD);
  decipher.setAuthTag(tag);
  try {
    return Buffer.concat([
      decipher.update(buf.subarray(HEADER + 12, buf.length - 16)),
      decipher.final(),
    ]);
  } catch {
    throw new Error("The encrypted backup can't be read with this VAULT_KEY, or it is damaged.");
  }
}
