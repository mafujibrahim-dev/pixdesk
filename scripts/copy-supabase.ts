/**
 * One-time move (MySQL plan, step M1): copies your account from Supabase Postgres into the
 * MySQL database in DATABASE_URL, keeping every id.
 *
 *   pnpm db:copy-supabase --dry-run   Copies, checks every value, then rolls back.
 *   pnpm db:copy-supabase             Copies for real (the MySQL account must be empty).
 *
 * Reads SUPABASE_DATABASE_URL (read-only: nothing in Supabase changes). Every table is copied,
 * including the webhook outbox and Telegram send records that backups leave out, so nothing
 * is sent twice. A copy of what was read is saved in backups/ first (git-ignored).
 * Then each table is read back from MySQL and compared value by value; any difference rolls
 * the whole copy back.
 */
import { resolve } from "node:path";
import postgres from "postgres";
import {
  BACKUP_FORMAT,
  mysqlMigrationsFor,
  RESTORE_ORDER,
  type BackupFile,
} from "../src/lib/backup-format";
import { portableRow, storedColumns } from "../src/lib/backup-rows";
import { connect, findUserId, requireEnv } from "./lib";
import { migrations, restoreInto, rowsInUse, save } from "./restore-core";

const stamp = () => new Date().toISOString().replace(/[:.]/g, "-");

/** Reads the owner's rows from Postgres, every value as text (exact), in portable form. */
async function readSupabase(url: string, ownerId: string): Promise<BackupFile> {
  const pg = postgres(url, { prepare: false, max: 1, connect_timeout: 20 });
  try {
    await pg.unsafe("set time zone 'UTC'");
    const [m] = await pg.unsafe<{ n: number }[]>(
      "select count(*)::int as n from drizzle.__drizzle_migrations",
    );
    const file: BackupFile = {
      format: BACKUP_FORMAT,
      version: 1,
      migrations: m?.n ?? 0,
      takenAt: new Date().toISOString(),
      ownerId,
      counts: {},
      tables: {},
    };
    for (const table of RESTORE_ORDER) {
      const types = await pg.unsafe<{ column_name: string; data_type: string }[]>(
        "select column_name, data_type from information_schema.columns where table_schema = 'public' and table_name = $1",
        [table],
      );
      const isArray = new Set(
        types.filter((t) => t.data_type === "ARRAY").map((t) => t.column_name),
      );
      const columns = storedColumns(table);
      const missing = columns.filter((c) => !types.some((t) => t.column_name === c.name));
      if (missing.length) {
        throw new Error(`${table}: Postgres has no ${missing.map((c) => c.name).join(", ")}`);
      }
      // Text keeps bigints, decimals and microsecond times exact; arrays come as JSON.
      const select = columns
        .map((c) => (isArray.has(c.name) ? `to_json("${c.name}")::text` : `"${c.name}"::text`))
        .map((expr, i) => `${expr} as "${columns[i]!.name}"`)
        .join(", ");
      const order = columns.some((c) => c.name === "created_at") ? "created_at, id" : "id";
      const rows = await pg.unsafe<Record<string, string | null>[]>(
        `select ${select} from "${table}" where owner_id = $1 order by ${order}`,
        [ownerId],
      );
      const [others] = await pg.unsafe<{ n: number }[]>(
        `select count(*)::int as n from "${table}" where owner_id <> $1`,
        [ownerId],
      );
      if (others?.n) console.log(`  ! ${table}: ${others.n} rows of another account are left out`);
      file.tables[table] = rows.map((r) => portableRow(columns, r, "text"));
      file.counts[table] = rows.length;
    }
    return file;
  } finally {
    await pg.end({ timeout: 5 });
  }
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const email = requireEnv("ALLOWED_EMAIL");
  const ownerId = await findUserId(email);
  if (!ownerId) throw new Error("No Supabase account for ALLOWED_EMAIL.");

  console.log("Reading Supabase…");
  const file = await readSupabase(requireEnv("SUPABASE_DATABASE_URL"), ownerId);
  const total = Object.values(file.counts).reduce((a, b) => a + (b ?? 0), 0);
  const record = resolve(`backups/supabase-copy-${stamp()}.json.gz`);
  save(file, record);
  console.log(`✓ Read ${total} rows; saved what was read to ${record}`);

  const { pool, end } = connect();
  try {
    const [[db]] = (await pool.query("select database() as name")) as unknown as [
      { name: string }[],
    ];
    console.log(`Copying into MySQL database ${db?.name}${dryRun ? " (dry run)" : ""}…`);
    const have = await migrations(pool);
    const need = mysqlMigrationsFor(file);
    if (need === null || need > have) {
      throw new Error(
        `Supabase has ${file.migrations} migrations, which needs ${need} in MySQL; this database has ${have}. Run pnpm db:migrate.`,
      );
    }
    if ((await rowsInUse(pool, ownerId)) > 0) {
      throw new Error("The MySQL account already has data. Nothing was changed.");
    }
    const copied = await restoreInto(pool, file, { id: ownerId, email }, dryRun);
    const width = Math.max(...Object.keys(copied).map((k) => k.length));
    for (const [table, n] of Object.entries(copied)) console.log(`  ${table.padEnd(width)}  ${n}`);
    const sum = Object.values(copied).reduce((a, b) => a + b, 0);
    console.log(
      dryRun
        ? `✓ Dry run: all ${sum} rows copy, and every value read back matches. Nothing was changed.`
        : `✓ Copied ${sum} rows; every value read back from MySQL matches Supabase.`,
    );
  } finally {
    await end();
  }
}

main().catch((err: unknown) => {
  console.error(`✗ ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
