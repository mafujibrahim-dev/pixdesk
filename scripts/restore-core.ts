/**
 * Backup and restore on MySQL, shared by db:restore and db:copy-supabase. Rows go through the
 * portable form (src/lib/backup-rows.ts), so a backup taken on Postgres restores here too.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { gunzipSync, gzipSync, strFromU8, strToU8 } from "fflate";
import type { Pool, PoolConnection } from "mysql2/promise";
import {
  BACKUP_FORMAT,
  BACKUP_TABLES,
  BACKUP_VERSION,
  checkBackup,
  RESTORE_ORDER,
  type BackupFile,
  type BackupRow,
  type CopyTable,
} from "../src/lib/backup-format";
import { isSealedBackup, openBackup } from "../src/lib/backup-crypto";
import { columnsOf, mysqlRow, portableRow, sameRows, storedColumns } from "../src/lib/backup-rows";
import { vaultKeysFromEnv } from "./lib";

type Conn = Pool | PoolConnection;
const name = (identifier: string) => `\`${identifier.replace(/`/g, "")}\``;

/** One table of an account, portable, oldest first. */
export async function readTable(conn: Conn, table: string, ownerId: string): Promise<BackupRow[]> {
  const columns = storedColumns(table);
  const order = columns.some((c) => c.name === "created_at") ? "created_at, id" : "id";
  const [rows] = await conn.query(
    `select ${columns.map((c) => name(c.name)).join(", ")} from ${name(table)} where owner_id = ? order by ${order}`,
    [ownerId],
  );
  return (rows as Record<string, unknown>[]).map((r) => portableRow(columns, r));
}

export async function migrations(conn: Conn): Promise<number> {
  const [rows] = await conn.query("select count(*) as n from __drizzle_migrations");
  return Number((rows as { n: unknown }[])[0]?.n ?? 0);
}

/** Every backed-up table of an account, as a backup file. */
export async function dump(
  conn: Conn,
  ownerId: string,
  tables: readonly CopyTable[] = BACKUP_TABLES,
): Promise<BackupFile> {
  const file: BackupFile = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    migrations: await migrations(conn),
    takenAt: new Date().toISOString(),
    ownerId,
    counts: {},
    tables: {},
  };
  for (const t of tables) {
    const rows = await readTable(conn, t, ownerId);
    file.tables[t] = rows;
    file.counts[t] = rows.length;
  }
  return file;
}

export function save(file: BackupFile, path: string) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, gzipSync(strToU8(JSON.stringify(file)), { level: 6 }));
}

/**
 * Reads a backup: .json, .json.gz, or the weekly encrypted copy from Telegram (.json.gz.enc,
 * decrypted with VAULT_KEY from .env.local).
 */
export function load(path: string): BackupFile {
  if (!existsSync(path)) throw new Error(`File not found: ${path}`);
  let raw: Uint8Array = readFileSync(path);
  if (isSealedBackup(raw)) raw = openBackup(raw, vaultKeysFromEnv());
  const gzipped = raw[0] === 0x1f && raw[1] === 0x8b;
  const text = gzipped ? strFromU8(gunzipSync(raw)) : Buffer.from(raw).toString("utf8");
  const checked = checkBackup(JSON.parse(text));
  if (!checked.ok) throw new Error(checked.reason);
  return checked.file;
}

/** Rows the account already has in the tables that matter (0 = safe to fill). */
export async function rowsInUse(conn: Conn, ownerId: string): Promise<number> {
  let total = 0;
  for (const t of ["clients", "projects", "payments", "invoices", "time_entries"]) {
    const [rows] = await conn.query(`select count(*) as n from ${name(t)} where owner_id = ?`, [
      ownerId,
    ]);
    total += Number((rows as { n: unknown }[])[0]?.n ?? 0);
  }
  return total;
}

/** The owner row every table points at (Supabase's user id until the app has its own sign-in). */
export async function ensureUser(conn: Conn, ownerId: string, email: string) {
  const [rows] = await conn.query("select email from users where id = ?", [ownerId]);
  if ((rows as unknown[]).length) return;
  await conn.query("insert into users (id, email) values (?, ?)", [ownerId, email.toLowerCase()]);
}

/**
 * Replaces the account's rows with the file's, in one transaction: empties the tables (children
 * first), inserts (parents first), reads every table back and compares it value by value. Any
 * difference rolls everything back. With `dryRun` it always rolls back.
 */
export async function restoreInto(
  pool: Pool,
  file: BackupFile,
  owner: { id: string; email: string },
  dryRun: boolean,
): Promise<Record<string, number>> {
  const ownerId = owner.id;
  const tables = RESTORE_ORDER.filter((t) => t in file.tables);
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    try {
      await ensureUser(conn, owner.id, owner.email);
      for (const t of [...RESTORE_ORDER].reverse()) {
        if (tables.includes(t))
          await conn.query(`delete from ${name(t)} where owner_id = ?`, [ownerId]);
      }
      for (const t of tables) {
        const rows = (file.tables[t] ?? []).map((r) => ({ ...r, owner_id: ownerId }));
        if (!rows.length) continue;
        const columns = columnsOf(t, rows[0]!);
        const list = columns.map((c) => name(c.name)).join(", ");
        for (let i = 0; i < rows.length; i += 500) {
          const values = rows.slice(i, i + 500).map((r) => mysqlRow(columns, r));
          await conn.query(`insert into ${name(t)} (${list}) values ?`, [values]);
        }
      }
      const restored: Record<string, number> = {};
      for (const t of tables) {
        const expected = (file.tables[t] ?? []).map((r) => ({ ...r, owner_id: ownerId }));
        const got = await readTable(conn, t, ownerId);
        if (got.length !== expected.length) {
          throw new Error(`${t}: expected ${expected.length} rows, got ${got.length}`);
        }
        const compared = expected[0] ? columnsOf(t, expected[0]).map((c) => c.name) : [];
        if (!sameRows(compared, expected, got)) {
          throw new Error(`${t}: restored values differ from the backup. Nothing was changed.`);
        }
        restored[t] = got.length;
      }
      if (dryRun) await conn.rollback();
      else await conn.commit();
      return restored;
    } catch (err) {
      await conn.rollback();
      throw err;
    }
  } finally {
    conn.release();
  }
}
