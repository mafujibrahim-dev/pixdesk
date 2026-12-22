/** Backup file format and CSV export rules. Pure: shared by the app, the tests and db:restore. */
import { TZDate } from "@date-fns/tz";
import { format } from "date-fns";
import { APP_TZ } from "./time";

/**
 * Every table that holds your data, parents before children (the order restore inserts in).
 * `backups` is left out: it only lists the backup files themselves.
 */
export const BACKUP_TABLES = [
  "settings",
  "lead_sources",
  "project_statuses",
  "fee_profiles",
  "payment_profiles",
  "fx_rates",
  "invoice_counters",
  "clients",
  "client_notes",
  "projects",
  "tasks",
  "checklist_items",
  "project_updates",
  "attachments",
  "retainers",
  "invoices",
  "invoice_items",
  "payments",
  "expenses",
  "time_entries",
  "revisions",
  "project_templates",
  "vault_entries",
  "activity_log",
  "notifications",
  "api_keys",
  "webhook_endpoints",
  "inbound_links",
  "import_batches",
] as const;
export type BackupTable = (typeof BACKUP_TABLES)[number];
/** Not in backups: the backup list itself, the webhook outbox and Telegram send records (short-lived). */
export const NOT_BACKED_UP = [
  "backups",
  "webhook_events",
  "webhook_deliveries",
  "telegram_alerts",
  "telegram_pending",
] as const;

/**
 * Sign-in data (authenticators, signed-in devices): never in backups, copies or restores.
 * Restoring an old session or 2FA key would undo a sign-out or a removed authenticator.
 */
export const AUTH_TABLES = ["auth_factors", "sessions"] as const;

/** Every table a full copy holds, in the order restore inserts them (parents first). */
export const RESTORE_ORDER = [...BACKUP_TABLES, ...NOT_BACKED_UP] as const;
export type CopyTable = (typeof RESTORE_ORDER)[number];

export const BACKUP_FORMAT = "pixdesk-backup";
/** 2: taken on MySQL. 1: taken on Postgres (Supabase), before December 2026; still restorable. */
export const BACKUP_VERSION = 2;

/**
 * The Postgres schema after its 11 migrations is the MySQL schema after its first 3, so a
 * version 1 backup with 11 migrations restores into a MySQL database at 3.
 */
const POSTGRES_TO_MYSQL_MIGRATIONS: Record<number, number> = { 11: 3 };

export type BackupRow = Record<string, unknown>;
export type BackupFile = {
  format: typeof BACKUP_FORMAT;
  version: 1 | 2;
  /** Number of database migrations applied when it was taken; restore needs the same. */
  migrations: number;
  takenAt: string;
  ownerId: string;
  counts: Partial<Record<CopyTable, number>>;
  tables: Partial<Record<CopyTable, BackupRow[]>>;
};

/** The MySQL migration count a backup needs, or null when no MySQL schema matches it. */
export function mysqlMigrationsFor(file: Pick<BackupFile, "version" | "migrations">) {
  if (file.version === 2) return file.migrations;
  return POSTGRES_TO_MYSQL_MIGRATIONS[file.migrations] ?? null;
}

/** Checks the shape of a parsed backup file. Returns a reason when it can't be used. */
export function checkBackup(
  data: unknown,
): { ok: true; file: BackupFile } | { ok: false; reason: string } {
  const f = data as Partial<BackupFile> | null;
  if (!f || typeof f !== "object" || f.format !== BACKUP_FORMAT) {
    return { ok: false, reason: "This isn't a PixDesk backup file." };
  }
  if (f.version !== 1 && f.version !== 2)
    return { ok: false, reason: `Unsupported backup version ${f.version}.` };
  if (typeof f.ownerId !== "string" || typeof f.migrations !== "number" || !f.tables) {
    return { ok: false, reason: "The backup file is incomplete." };
  }
  for (const [name, rows] of Object.entries(f.tables)) {
    if (!(RESTORE_ORDER as readonly string[]).includes(name)) {
      return { ok: false, reason: `Unknown table in backup: ${name}` };
    }
    if (!Array.isArray(rows)) return { ok: false, reason: `Table ${name} isn't a list.` };
    for (const r of rows) {
      if (!r || typeof r !== "object" || (r as BackupRow).owner_id !== f.ownerId) {
        return { ok: false, reason: `A row in ${name} belongs to another account.` };
      }
    }
  }
  return { ok: true, file: f as BackupFile };
}

/* ---------------------------------- CSV ---------------------------------- */

/** Columns never exported to CSV: internal ids of the account and encrypted vault values. */
const HIDDEN = new Set(["owner_id", "secret_cipher", "notes_cipher"]);

/** The currency of a money column, from the row. */
function currencyOf(column: string, row: BackupRow): string | null {
  if (column.includes("_bdt_")) return "BDT";
  if (column.includes("_reporting_")) return (row.reporting_currency as string) ?? null;
  if (column === "expected_value_minor") return (row.expected_currency as string) ?? null;
  return (row.currency as string) ?? null;
}

/** "123456" minor units → "1234.56" (all supported currencies have 2 decimals). */
export function minorText(value: unknown): string {
  if (value === null || value === undefined || value === "") return "";
  const n = BigInt(String(value));
  const neg = n < 0n;
  const abs = neg ? -n : n;
  const whole = abs / 100n;
  const frac = String(abs % 100n).padStart(2, "0");
  return `${neg ? "-" : ""}${whole}.${frac}`;
}

/** A stored timestamp ("2026-12-17 11:00:00+00" or ISO) as Dhaka time "2026-12-17 17:00". */
export function dhakaText(value: unknown): string {
  if (value === null || value === undefined || value === "") return "";
  const d =
    value instanceof Date ? value : new Date(String(value).replace(" ", "T").replace(/\+00$/, "Z"));
  return Number.isNaN(d.getTime())
    ? String(value)
    : format(new TZDate(d, APP_TZ), "yyyy-MM-dd HH:mm");
}

/** The CSV columns and cell values for one table's rows. */
export function csvTable(rows: BackupRow[]): { header: string[]; cells: string[][] } {
  const keys = rows[0] ? Object.keys(rows[0]) : [];
  const header: string[] = [];
  const cols: { key: string; cell: (row: BackupRow) => string }[] = [];
  for (const key of keys) {
    if (HIDDEN.has(key)) continue;
    if (key.endsWith("_minor")) {
      const name = key.replace(/_minor$/, "");
      cols.push({ key: name, cell: (r) => minorText(r[key]) });
      if (
        !keys.includes("currency") ||
        key.includes("_bdt_") ||
        key.includes("_reporting_") ||
        key === "expected_value_minor"
      ) {
        cols.push({
          key: `${name}_currency`,
          cell: (r) => (r[key] === null ? "" : (currencyOf(key, r) ?? "")),
        });
      }
    } else if (key.endsWith("_bp")) {
      cols.push({
        key: key.replace(/_bp$/, "_percent"),
        cell: (r) => (r[key] == null ? "" : String(Number(r[key]) / 100)),
      });
    } else if (key === "qty_milli") {
      cols.push({ key: "qty", cell: (r) => (r[key] == null ? "" : String(Number(r[key]) / 1000)) });
    } else if (key.endsWith("_at")) {
      cols.push({ key: `${key}_dhaka`, cell: (r) => dhakaText(r[key]) });
    } else {
      cols.push({ key, cell: (r) => plain(r[key]) });
    }
  }
  if (keys.includes("secret_cipher")) {
    cols.push({ key: "has_secret", cell: (r) => String(r.secret_cipher != null) });
  }
  for (const c of cols) header.push(c.key);
  return { header, cells: rows.map((r) => cols.map((c) => c.cell(r))) };
}

function plain(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (Array.isArray(v))
    return v.map((x) => (typeof x === "object" ? JSON.stringify(x) : String(x))).join("; ");
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

/** RFC 4180 CSV with a BOM so Excel reads UTF-8 (Bangla, ৳) correctly. */
export function toCsv(header: string[], cells: string[][]): string {
  const esc = (s: string) => {
    // A leading = + - @ would run as a formula in spreadsheets.
    const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d/.test(s) ? `'${s}` : s;
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return "\uFEFF" + [header, ...cells].map((line) => line.map(esc).join(",")).join("\r\n") + "\r\n";
}
