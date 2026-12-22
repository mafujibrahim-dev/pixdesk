/**
 * pnpm vault:init   Adds a new random VAULT_KEY to .env.local if there isn't one. Never prints it.
 * pnpm vault:rotate Makes a new key, re-encrypts every vault value with it, and keeps the old key
 *                   as VAULT_KEY_OLD so a running app (the live site) can still read values until you
 *                   update its env. Never prints a key or a secret.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { config } from "dotenv";
import {
  aadFor,
  decrypt,
  encrypt,
  newVaultKey,
  parseVaultKey,
  type VaultKey,
} from "../src/lib/vault-crypto";
import { upsertEnv } from "./env-file";
import { connect } from "./lib";

const ENV_PATH = resolve(process.cwd(), ".env.local");

function readEnvFile() {
  return existsSync(ENV_PATH) ? readFileSync(ENV_PATH, "utf8") : "";
}

function init() {
  const env = config({ path: ENV_PATH, quiet: true }).parsed ?? {};
  if (env.VAULT_KEY) {
    parseVaultKey(env.VAULT_KEY, Number(env.VAULT_KEY_VERSION ?? 1));
    console.log("✓ VAULT_KEY is already set in .env.local (left unchanged).");
    return;
  }
  writeFileSync(
    ENV_PATH,
    upsertEnv(readEnvFile(), { VAULT_KEY: newVaultKey(), VAULT_KEY_VERSION: "1" }),
    "utf8",
  );
  console.log("✓ Added a new VAULT_KEY to .env.local.");
  console.log(
    "  Copy it into your password manager now, and into the live app's environment when you deploy.",
  );
  console.log("  Without it nobody, including you, can read the vault's secrets.");
}

async function rotate() {
  const env = config({ path: ENV_PATH, quiet: true }).parsed ?? {};
  const current = parseVaultKey(env.VAULT_KEY, Number(env.VAULT_KEY_VERSION ?? 1));
  const keys: VaultKey[] = [current];
  if (env.VAULT_KEY_OLD)
    keys.push(parseVaultKey(env.VAULT_KEY_OLD, Number(env.VAULT_KEY_OLD_VERSION)));
  const next = parseVaultKey(newVaultKey(), current.version + 1);

  const { pool, end } = connect();
  let count = 0;
  let webhooks = 0;
  let factors = 0;
  const tx = await pool.getConnection();
  try {
    await tx.beginTransaction();
    try {
      const [rows] = await tx.query(
        "select id, secret_cipher, notes_cipher from vault_entries for update",
      );
      for (const r of rows as {
        id: string;
        secret_cipher: string | null;
        notes_cipher: string | null;
      }[]) {
        const re = (stored: string | null, field: "secret" | "notes") =>
          stored === null
            ? null
            : encrypt(decrypt(stored, keys, aadFor(r.id, field)), next, aadFor(r.id, field));
        await tx.query(
          "update vault_entries set secret_cipher = ?, notes_cipher = ? where id = ?",
          [re(r.secret_cipher, "secret"), re(r.notes_cipher, "notes"), r.id],
        );
        count += 1;
      }
      // Webhook signing secrets (Phase 4) are encrypted with the same key.
      const [hooks] = await tx.query("select id, secret_cipher from webhook_endpoints for update");
      for (const h of hooks as { id: string; secret_cipher: string }[]) {
        const aad = `${h.id}:webhook_secret`;
        await tx.query("update webhook_endpoints set secret_cipher = ? where id = ?", [
          encrypt(decrypt(h.secret_cipher, keys, aad), next, aad),
          h.id,
        ]);
        webhooks += 1;
      }
      // Authenticator keys (sign-in, M2) too.
      const [auth] = await tx.query("select id, secret_cipher from auth_factors for update");
      for (const a of auth as { id: string; secret_cipher: string }[]) {
        const aad = `${a.id}:totp`;
        await tx.query("update auth_factors set secret_cipher = ? where id = ?", [
          encrypt(decrypt(a.secret_cipher, keys, aad), next, aad),
          a.id,
        ]);
        factors += 1;
      }
      await tx.commit();
    } catch (err) {
      await tx.rollback();
      throw err;
    }
  } finally {
    tx.release();
    await end();
  }
  writeFileSync(
    ENV_PATH,
    upsertEnv(readEnvFile(), {
      VAULT_KEY: next.key.toString("base64url"),
      VAULT_KEY_VERSION: String(next.version),
      VAULT_KEY_OLD: current.key.toString("base64url"),
      VAULT_KEY_OLD_VERSION: String(current.version),
    }),
    "utf8",
  );
  console.log(
    `✓ Re-encrypted ${count} vault entr${count === 1 ? "y" : "ies"}, ${webhooks} webhook secret(s) and ${factors} authenticator key(s) with key version ${next.version}.`,
  );
  console.log("  .env.local now has the new VAULT_KEY (and the old one as VAULT_KEY_OLD).");
  console.log("  Save the new key in your password manager and update the live app's VAULT_KEY,");
  console.log("  VAULT_KEY_VERSION, VAULT_KEY_OLD and VAULT_KEY_OLD_VERSION. You can remove the");
  console.log("  _OLD pair once every place uses the new key.");
}

const mode = process.argv[2];
(mode === "rotate" ? rotate() : Promise.resolve(init())).catch((err: unknown) => {
  // Messages from parseVaultKey/decrypt never contain key material.
  console.error(`✗ ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
