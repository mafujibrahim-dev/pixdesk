import "server-only";
import { drizzle } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
import { serverEnv } from "@/lib/server-env";
import * as schema from "./schema";

/**
 * Server-side database client (MariaDB on cPanel).
 *
 * There is no row-level security: every query must filter by `ownerId` from the signed-in user
 * (use requireOwner()). Each connection is set to UTC (DATETIME values are UTC) and utf8mb4.
 * Big numbers come back as strings (money is BIGINT minor units; never lose precision).
 */
const globalForDb = globalThis as unknown as { pool?: mysql.Pool };

function createPool() {
  const pool = mysql.createPool({
    uri: serverEnv.DATABASE_URL,
    connectionLimit: 5,
    maxIdle: 2,
    // Close idle connections before a router drops them silently (a query on one would hang).
    idleTimeout: 20_000,
    enableKeepAlive: true,
    charset: "utf8mb4_unicode_ci",
    timezone: "Z",
    supportBigNumbers: true,
    bigNumberStrings: true,
    dateStrings: true,
  });
  // DATETIME defaults and now() use the session time zone: make it UTC on every connection.
  pool.on("connection", (conn) => {
    conn.query("SET time_zone = '+00:00'");
  });
  return pool;
}

const pool = globalForDb.pool ?? createPool();
if (process.env.NODE_ENV !== "production") globalForDb.pool = pool;

export const db = drizzle(pool, { schema, mode: "default" });
export { schema };
