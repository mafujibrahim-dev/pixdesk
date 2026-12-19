import "server-only";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { serverEnv } from "@/lib/server-env";
import * as schema from "./schema";

/**
 * Server-side database client.
 *
 * This connects as the database owner, so Row-Level Security does NOT apply here.
 * Every query must filter by `ownerId` from the signed-in session (use requireOwner()).
 * RLS protects the Supabase REST API and anon key.
 */
const globalForDb = globalThis as unknown as { pgClient?: postgres.Sql };

// prepare: false is required by Supabase's transaction-mode pooler (port 6543).
// idle_timeout/max_lifetime: never reuse a pooled connection a router may have dropped silently
// (a query on one hangs instead of failing, and can leave a transaction open on the server).
const client =
  globalForDb.pgClient ??
  postgres(serverEnv.DATABASE_URL, { prepare: false, max: 5, idle_timeout: 20, max_lifetime: 300 });
if (process.env.NODE_ENV !== "production") globalForDb.pgClient = client;

export const db = drizzle(client, { schema });
export { schema };
