/**
 * Shared helpers for CLI scripts. Scripts run outside Next.js, so they build their own
 * DB client instead of importing src/db (which is marked server-only).
 */
import { createClient } from "@supabase/supabase-js";
import { config } from "dotenv";
import { drizzle } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
import * as schema from "../src/db/schema";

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

export function adminClient() {
  return createClient(
    requireEnv("NEXT_PUBLIC_SUPABASE_URL"),
    requireEnv("SUPABASE_SERVICE_ROLE_KEY"),
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}

/** Finds the Supabase user id for an email, or null. */
export async function findUserId(email: string): Promise<string | null> {
  const admin = adminClient();
  const target = email.trim().toLowerCase();
  for (let page = 1; page < 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const hit = data.users.find((u) => u.email?.toLowerCase() === target);
    if (hit) return hit.id;
    if (data.users.length < 200) return null;
  }
  return null;
}

export { schema };
