/**
 * Double-click scripts/mysql-env.cmd (or pnpm setup:env). Asks for the cPanel MySQL user's
 * password (shown as *), tests it against both databases, and saves MYSQL_DEV_URL and
 * MYSQL_LIVE_URL to .env.local. DATABASE_URL (what the app and scripts use) is set to the dev
 * database when it isn't a MySQL URL yet. The password is never printed.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import mysql from "mysql2/promise";
import { upsertEnv } from "./env-file";
import { askHidden } from "./prompt";

const HOST = "crown.mywhiteserver.com";
const USER = "pixgads_crm";
const DBS = { MYSQL_DEV_URL: "pixgads_crm_dev", MYSQL_LIVE_URL: "pixgads_crm_live" } as const;

async function main() {
  const password = (await askHidden(`Password for MySQL user ${USER}: `)).trim();
  if (!password) throw new Error("No password typed.");
  const updates: Record<string, string> = {};
  for (const [key, db] of Object.entries(DBS)) {
    const conn = await mysql
      .createConnection({
        host: HOST,
        port: 3306,
        user: USER,
        password,
        database: db,
        connectTimeout: 10000,
      })
      .catch((e: { code?: string }) => {
        throw new Error(
          `Couldn't open ${db} (${e.code ?? "error"}). Check the password and that the user is added to it.`,
        );
      });
    const [rows] = await conn.query("select version() as v");
    await conn.end();
    console.log(`✓ ${db}: connected (${(rows as { v: string }[])[0]?.v})`);
    updates[key] = `mysql://${USER}:${encodeURIComponent(password)}@${HOST}:3306/${db}`;
  }
  const path = resolve(process.cwd(), ".env.local");
  const before = existsSync(path) ? readFileSync(path, "utf8") : "";
  const current = /^DATABASE_URL=(.*)$/m.exec(before)?.[1]?.trim() ?? "";
  if (!current.startsWith("mysql://")) updates.DATABASE_URL = updates.MYSQL_DEV_URL!;
  writeFileSync(path, upsertEnv(before, updates), "utf8");
  console.log(
    `✓ Saved MYSQL_DEV_URL and MYSQL_LIVE_URL${updates.DATABASE_URL ? " (DATABASE_URL = dev)" : ""} to .env.local. You can close this window.`,
  );
}

main().catch((e: unknown) => {
  console.error(`✗ ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});
