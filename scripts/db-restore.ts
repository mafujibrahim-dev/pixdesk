/**
 * pnpm db:backup [file]                 Saves a backup of your account to a local file
 *                                       (default: backups/pixdesk-backup-<time>.json.gz).
 * pnpm db:restore <file>                Restores a backup (.json or .json.gz) into an account
 *                                       that has no clients, projects or money yet.
 * pnpm db:restore <file> --replace      Replaces everything in the account. Asks you to type the
 *                                       account email and saves a local backup first.
 * pnpm db:restore <file> --dry-run      Does the whole restore in a transaction, checks the
 *                                       counts, then rolls back. Changes nothing.
 *
 * The account is the one for ALLOWED_EMAIL. Vault secrets come back encrypted: the same
 * VAULT_KEY is needed to read them.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { gunzipSync, gzipSync, strToU8, strFromU8 } from "fflate";
import type postgres from "postgres";
import {
  BACKUP_FORMAT,
  BACKUP_TABLES,
  BACKUP_VERSION,
  checkBackup,
  type BackupFile,
  type BackupRow,
} from "../src/lib/backup-format";
import { connect, findUserId, requireEnv } from "./lib";
import { ask } from "./prompt";

type Sql = postgres.Sql | postgres.TransactionSql;

async function dump(sql: Sql, ownerId: string): Promise<BackupFile> {
  const tables: BackupFile["tables"] = {};
  const counts: BackupFile["counts"] = {};
  for (const name of BACKUP_TABLES) {
    // Timestamps as text, exactly like the app's backup (drizzle returns them unparsed).
    const rows = await sql.unsafe<BackupRow[]>(
      `select to_jsonb(t) as row from ${name} t where owner_id = $1 order by created_at, id`,
      [ownerId],
    );
    tables[name] = rows.map((r) => r.row as BackupRow);
    counts[name] = rows.length;
  }
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    migrations: await migrations(sql),
    takenAt: new Date().toISOString(),
    ownerId,
    counts,
    tables,
  };
}

async function migrations(sql: Sql) {
  const [m] = await sql<
    { n: number }[]
  >`select count(*)::int as n from drizzle.__drizzle_migrations`;
  return m?.n ?? 0;
}

function save(file: BackupFile, path: string) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, gzipSync(strToU8(JSON.stringify(file)), { level: 6 }));
}

function load(path: string): BackupFile {
  if (!existsSync(path)) throw new Error(`File not found: ${path}`);
  const raw = readFileSync(path);
  const text = path.endsWith(".gz") ? strFromU8(gunzipSync(raw)) : raw.toString("utf8");
  const checked = checkBackup(JSON.parse(text));
  if (!checked.ok) throw new Error(checked.reason);
  return checked.file;
}

const stamp = () => new Date().toISOString().replace(/[:.]/g, "-");

async function ownerOf() {
  const email = requireEnv("ALLOWED_EMAIL");
  const id = await findUserId(email);
  if (!id) throw new Error("No account exists for ALLOWED_EMAIL. Run pnpm owner:create first.");
  return { email, id };
}

async function backupCmd(out?: string) {
  const owner = await ownerOf();
  const { sql } = connect();
  try {
    const file = await dump(sql, owner.id);
    const path = resolve(out ?? `backups/pixdesk-backup-${stamp()}.json.gz`);
    save(file, path);
    const rows = Object.values(file.counts).reduce((a, b) => a + (b ?? 0), 0);
    console.log(`✓ Saved ${rows} rows to ${path}`);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

class DryRun extends Error {}

/**
 * One comparable form for a value from either backup format (the app keeps bigints and
 * timestamps as text; db:backup has JSON numbers and ISO timestamps).
 */
function norm(v: unknown): unknown {
  if (v === null || v === undefined) return null;
  if (typeof v === "string" && /^\d{4}-\d\d-\d\d[ T]\d\d:\d\d/.test(v)) {
    const d = new Date(v.replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00"));
    return Number.isNaN(d.getTime()) ? v : d.toISOString();
  }
  if (typeof v === "boolean") return String(v);
  if (typeof v === "number" || typeof v === "bigint") return decimal(String(v));
  if (typeof v === "string" && /^-?\d+\.\d+$/.test(v)) return decimal(v);
  if (Array.isArray(v)) return v.map(norm);
  if (typeof v === "object") {
    return Object.fromEntries(
      Object.keys(v as object)
        .sort()
        .map((k) => [k, norm((v as Record<string, unknown>)[k])]),
    );
  }
  return v;
}

/** "122.45000000" and 122.45 are the same numeric value. */
function decimal(text: string) {
  return text.includes(".") ? text.replace(/\.?0+$/, "") : text;
}

function sameRows(a: BackupRow[], b: BackupRow[]) {
  const key = (r: BackupRow) => JSON.stringify(norm(r));
  const left = a.map(key).sort();
  const right = b.map(key).sort();
  return left.length === right.length && left.every((x, i) => x === right[i]);
}

async function restoreCmd(path: string, replace: boolean, dryRun: boolean) {
  const file = load(resolve(path));
  const owner = await ownerOf();
  const { sql } = connect();
  try {
    const have = await migrations(sql);
    if (have !== file.migrations) {
      throw new Error(
        `The backup was taken with ${file.migrations} database migrations, this database has ${have}. ` +
          "Run pnpm db:migrate (or restore into a matching version) first.",
      );
    }
    const [used] = await sql<{ n: number }[]>`
      select (select count(*) from clients where owner_id = ${owner.id})
           + (select count(*) from projects where owner_id = ${owner.id})
           + (select count(*) from payments where owner_id = ${owner.id})
           + (select count(*) from invoices where owner_id = ${owner.id})
           + (select count(*) from time_entries where owner_id = ${owner.id}) as n`;
    if (used!.n > 0 && !replace) {
      throw new Error(
        "This account already has data. Use --replace to replace everything (a backup is saved first), " +
          "or --dry-run to test.",
      );
    }
    if (replace && !dryRun) {
      const typed = await ask(
        `This replaces ALL data of ${owner.email}. Type that email to go on: `,
      );
      if (typed.trim().toLowerCase() !== owner.email.toLowerCase()) {
        throw new Error("The email didn't match. Nothing was changed.");
      }
      const safety = resolve(`backups/pre-restore-${stamp()}.json.gz`);
      save(await dump(sql, owner.id), safety);
      console.log(`✓ Saved the current data first: ${safety}`);
    }

    const restored: Record<string, number> = {};
    try {
      await sql.begin(async (tx) => {
        // Children first when emptying, parents first when filling.
        for (const name of [...BACKUP_TABLES].reverse()) {
          await tx.unsafe(`delete from ${name} where owner_id = $1`, [owner.id]);
        }
        for (const name of BACKUP_TABLES) {
          const rows = (file.tables[name] ?? []).map((r) => ({ ...r, owner_id: owner.id }));
          if (!rows.length) continue;
          const cols = Object.keys(rows[0]!)
            .map((c) => `"${c.replace(/"/g, "")}"`)
            .join(", ");
          // json_populate_recordset turns each JSON row back into the table's own types
          // (enums, arrays, jsonb, timestamps) without per-column code.
          await tx.unsafe(
            `insert into ${name} (${cols}) select ${cols} from json_populate_recordset(null::${name}, $1::json)`,
            [JSON.stringify(rows)],
          );
        }
        const after = await dump(tx, owner.id);
        for (const name of BACKUP_TABLES) {
          const want = file.counts[name] ?? file.tables[name]?.length ?? 0;
          const got = after.counts[name] ?? 0;
          if (want !== got) throw new Error(`${name}: expected ${want} rows, got ${got}`);
          const expected = (file.tables[name] ?? []).map((r) => ({ ...r, owner_id: owner.id }));
          if (!sameRows(expected, after.tables[name] ?? [])) {
            throw new Error(
              `${name}: restored values differ from the backup. Nothing was changed.`,
            );
          }
          restored[name] = got;
        }
        if (dryRun) throw new DryRun();
      });
    } catch (err) {
      if (!(err instanceof DryRun)) throw err;
    }
    const total = Object.values(restored).reduce((a, b) => a + b, 0);
    console.log(
      dryRun
        ? `✓ Dry run: all ${total} rows would be restored, every value matches. Nothing was changed.`
        : `✓ Restored ${total} rows from a backup taken ${file.takenAt}.`,
    );
    if (!dryRun && (file.tables.vault_entries?.length ?? 0) > 0) {
      console.log(
        "  Vault secrets are still encrypted: this app needs the VAULT_KEY from back then.",
      );
    }
  } finally {
    await sql.end({ timeout: 5 });
  }
}

const [cmd, ...args] = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const positional = args.filter((a) => !a.startsWith("--"));
const run =
  cmd === "backup"
    ? backupCmd(positional[0])
    : positional[0]
      ? restoreCmd(positional[0], flags.has("--replace"), flags.has("--dry-run"))
      : Promise.reject(new Error("Usage: pnpm db:restore <file> [--replace] [--dry-run]"));
run.catch((err: unknown) => {
  console.error(`✗ ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
