/**
 * Shared helpers for CLI scripts. Scripts run outside Next.js, so they build their own
 * DB client instead of importing src/db (which is marked server-only).
 */
import { config } from "dotenv";
import { drizzle } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
import * as schema from "../src/db/schema";
import { parseVaultKey, type VaultKey } from "../src/lib/vault-crypto";

config({ path: ".env.local" });

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing ${name}. Add it to .env.local (see .env.example).`);
    process.exit(1);
  }
  return value;
}

/** The same connection settings as the app (src/db/index.ts): UTC, utf8mb4, big numbers as text. */
export function mysqlOptions(url: string): mysql.PoolOptions {
  return {
    uri: url,
    connectionLimit: 2,
    charset: "utf8mb4_unicode_ci",
    timezone: "Z",
    supportBigNumbers: true,
    bigNumberStrings: true,
    dateStrings: true,
    connectTimeout: 20_000,
  };
}

export function connect(url = requireEnv("DATABASE_URL")) {
  if (!url.startsWith("mysql://")) {
    console.error("DATABASE_URL must be a mysql:// URL (see docs/plans/mysql-migration.md).");
    process.exit(1);
  }
  const pool = mysql.createPool(mysqlOptions(url));
  pool.on("connection", (c) => {
    c.query("SET time_zone = '+00:00'");
  });
  const db = drizzle(pool, { schema, mode: "default" });
  return { pool, db, end: () => pool.end() };
}

/** Rows a mysql2 UPDATE/DELETE matched. */
export function matched(result: unknown): number {
  const header = Array.isArray(result) ? result[0] : result;
  return (header as { affectedRows?: number } | undefined)?.affectedRows ?? 0;
}

/** Your user id in the database (the users table), or null. */
export async function findUserId(email: string): Promise<string | null> {
  const { pool, end } = connect();
  try {
    const [rows] = await pool.query("select id from users where email = ?", [
      email.trim().toLowerCase(),
    ]);
    return (rows as { id: string }[])[0]?.id ?? null;
  } finally {
    await end();
  }
}

/** VAULT_KEY (and VAULT_KEY_OLD during a rotation) from .env.local. Never printed. */
export function vaultKeysFromEnv(): VaultKey[] {
  const keys = [parseVaultKey(requireEnv("VAULT_KEY"), Number(process.env.VAULT_KEY_VERSION ?? 1))];
  if (process.env.VAULT_KEY_OLD && process.env.VAULT_KEY_OLD_VERSION) {
    keys.push(parseVaultKey(process.env.VAULT_KEY_OLD, Number(process.env.VAULT_KEY_OLD_VERSION)));
  }
  return keys;
}

export { schema };
