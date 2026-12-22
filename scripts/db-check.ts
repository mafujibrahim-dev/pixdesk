/**
 * Read-only health check of the database setup. Never prints connection strings.
 *
 *   pnpm db:check
 *
 * For DATABASE_URL (and MYSQL_LIVE_URL when set): connects, then reports the server, the
 * character set, tables, migrations, the stage-date triggers and the owner row.
 */
import { config } from "dotenv";
import mysql from "mysql2/promise";

config({ path: ".env.local", quiet: true });

const EXPECTED_TABLES = 37;

async function one<T>(conn: mysql.Connection, query: string, values: unknown[] = []) {
  const [rows] = await conn.query(query, values);
  return (rows as T[])[0];
}

async function check(key: "DATABASE_URL" | "MYSQL_LIVE_URL") {
  const url = process.env[key];
  if (!url) return console.log(key === "DATABASE_URL" ? `✗ ${key} is not set` : `- ${key} not set`);
  if (!url.startsWith("mysql://")) {
    console.log(`✗ ${key} isn't a mysql:// URL (run pnpm setup:env)`);
    process.exitCode = 1;
    return;
  }
  let conn: mysql.Connection | undefined;
  try {
    conn = await mysql.createConnection({ uri: url, connectTimeout: 15_000 });
    const info = await one<{ v: string; db: string; cs: string }>(
      conn,
      "select version() as v, database() as db, @@character_set_database as cs",
    );
    console.log(`✓ ${key} connects: ${info?.db} on ${info?.v}`);
    console.log(`  ${info?.cs === "utf8mb4" ? "✓" : "✗"} character set ${info?.cs}`);

    const tables = await one<{ n: number }>(
      conn,
      "select count(*) as n from information_schema.tables where table_schema = database() and table_name <> '__drizzle_migrations'",
    );
    const n = Number(tables?.n ?? 0);
    console.log(
      `  ${n === EXPECTED_TABLES ? "✓" : "✗"} tables: ${n} (expected ${EXPECTED_TABLES})`,
    );

    const latin = await one<{ n: number }>(
      conn,
      "select count(*) as n from information_schema.tables where table_schema = database() and table_collation not like 'utf8mb4%'",
    );
    if (Number(latin?.n)) console.log(`  ✗ ${latin?.n} tables aren't utf8mb4`);

    const mig = await one<{ n: number }>(
      conn,
      "select count(*) as n from information_schema.tables where table_schema = database() and table_name = '__drizzle_migrations'",
    );
    const applied = Number(mig?.n)
      ? Number(
          (await one<{ n: number }>(conn, "select count(*) as n from __drizzle_migrations"))?.n,
        )
      : 0;
    console.log(`  migrations applied: ${applied}`);

    const triggers = await one<{ n: number }>(
      conn,
      "select count(*) as n from information_schema.triggers where trigger_schema = database() and trigger_name like 'clients_stage_dates%'",
    );
    console.log(
      `  ${Number(triggers?.n) === 2 ? "✓" : "✗"} client stage-date triggers: ${triggers?.n}`,
    );

    if (n > 0) {
      const allowed = process.env.ALLOWED_EMAIL?.trim().toLowerCase();
      const owner = allowed
        ? await one<{ id: string }>(conn, "select id from users where email = ?", [allowed])
        : undefined;
      console.log(
        `  ${owner ? "✓" : "✗"} owner row for ALLOWED_EMAIL ${owner ? "exists" : "missing"}`,
      );
      if (owner) {
        const auth = await one<{ pw: number; factors: number }>(
          conn,
          "select (select count(*) from users where id = ? and password_hash is not null) as pw, (select count(*) from auth_factors where owner_id = ? and verified_at is not null) as factors",
          [owner.id, owner.id],
        );
        console.log(
          `  ${Number(auth?.pw) ? "✓" : "✗"} password ${Number(auth?.pw) ? "set" : "not set (pnpm owner:create)"}`,
        );
        console.log(`  authenticators: ${auth?.factors}`);
        const clients = await one<{ n: number }>(
          conn,
          "select count(*) as n from clients where owner_id = ?",
          [owner.id],
        );
        console.log(`  clients: ${clients?.n}`);
      }
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.log(`✗ ${key} failed: ${msg.replaceAll(url, "<url>")}`);
    process.exitCode = 1;
  } finally {
    await conn?.end();
  }
}

async function main() {
  await check("DATABASE_URL");
  await check("MYSQL_LIVE_URL");
}

void main();
