/**
 * The database step of a release, bundled into it as migrate.cjs (deploy/package.sh) and run on the
 * server by deploy.sh:
 *
 *   node migrate.cjs check <settings file>   exit 0: nothing to do · 10: changes are waiting
 *   node migrate.cjs apply <settings file>   applies them
 *
 * deploy.sh asks the running app for a backup in between: only the old version knows the old
 * tables exactly. Never prints the database address.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/mysql2";
import { migrate } from "drizzle-orm/mysql2/migrator";
import mysql from "mysql2/promise";

const [mode, settingsFile] = process.argv.slice(2);
const folder = join(__dirname, "drizzle");

async function applied(conn: mysql.Connection): Promise<number> {
  const [t] = await conn.query(
    "select count(*) as n from information_schema.tables where table_schema = database() and table_name = '__drizzle_migrations'",
  );
  if (!Number((t as { n: unknown }[])[0]!.n)) return 0;
  const [r] = await conn.query("select count(*) as n from __drizzle_migrations");
  return Number((r as { n: unknown }[])[0]!.n);
}

async function main() {
  if ((mode !== "check" && mode !== "apply") || !settingsFile)
    throw new Error("usage: check|apply");
  const uri = /^DATABASE_URL=(.*)$/m.exec(readFileSync(settingsFile, "utf8"))?.[1]?.trim();
  if (!uri?.startsWith("mysql://")) throw new Error("DATABASE_URL is missing in the settings file");
  const journal = JSON.parse(readFileSync(join(folder, "meta", "_journal.json"), "utf8")) as {
    entries: unknown[];
  };
  const conn = await mysql.createConnection({ uri, connectTimeout: 20_000 });
  try {
    const have = await applied(conn);
    const waiting = Math.max(0, journal.entries.length - have);
    if (mode === "check") {
      console.log(waiting ? `database: ${waiting} change(s) waiting` : "database: up to date");
      return waiting ? 10 : 0;
    }
    const [l] = await conn.query("select get_lock('pixdesk_migrate', 30) as ok");
    if (Number((l as { ok: unknown }[])[0]!.ok) !== 1) throw new Error("another update is running");
    await migrate(drizzle(conn), { migrationsFolder: folder });
    const now = await applied(conn);
    if (now < journal.entries.length)
      throw new Error(`only ${now} of ${journal.entries.length} applied`);
    console.log(`database: ${now - have} change(s) applied, now at ${now}`);
    return 0;
  } finally {
    await conn.end();
  }
}

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    const e = err as { message?: string; cause?: { message?: string } };
    console.error(
      `database: FAILED: ${(e.cause?.message ?? e.message ?? String(err)).slice(0, 300)}`,
    );
    process.exit(1);
  },
);
