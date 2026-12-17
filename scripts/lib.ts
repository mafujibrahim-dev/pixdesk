/**
 * Shared helpers for CLI scripts. Scripts run outside Next.js, so they build their own
 * DB client instead of importing src/db (which is marked server-only).
 */
import { createClient } from "@supabase/supabase-js";
import { config } from "dotenv";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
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

export function connect() {
  const url = process.env.DIRECT_DATABASE_URL ?? requireEnv("DATABASE_URL");
  const sql = postgres(url, { prepare: false, max: 1 });
  return { sql, db: drizzle(sql, { schema }) };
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
