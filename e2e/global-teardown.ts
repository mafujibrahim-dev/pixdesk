import { config } from "dotenv";
import mysql from "mysql2/promise";

/**
 * After a run: removes the sessions the tests signed in with (they never sign out), so
 * Settings → Security only lists real devices. Only sessions whose user agent carries the
 * tests' " PixDeskE2E" marker (playwright.config.ts) are touched.
 */
export default async function globalTeardown() {
  config({ path: ".env.local", quiet: true });
  const url = process.env.DATABASE_URL;
  if (!url?.startsWith("mysql://")) return;
  const conn = await mysql.createConnection({ uri: url });
  try {
    await conn.query("delete from sessions where user_agent like '%PixDeskE2E%'");
  } finally {
    await conn.end();
  }
}
