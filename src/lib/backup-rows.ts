/**
 * Rows as plain JSON ("portable"): ISO times, true/false, parsed JSON, money and rates as exact
 * text. The same shape whichever database a row came from, so a backup taken on Postgres
 * restores on MySQL. Shared by the app's backups, db:restore and the Supabase copy.
 * Pure: no connection; it only reads the schema's column types.
 */
import { is, type Column } from "drizzle-orm";
import { getTableConfig, MySqlTable } from "drizzle-orm/mysql-core";
import * as schema from "../db/schema";
import type { BackupRow } from "./backup-format";

export type ValueKind = "instant" | "day" | "bool" | "json" | "int" | "text";

/** How a column's values are kept. bigint and decimal are "text", so they stay exact. */
export function kindOf(column: Column): ValueKind {
  const type = column.getSQLType().toLowerCase();
  if (type.startsWith("datetime") || type.startsWith("timestamp")) return "instant";
  if (type === "date") return "day";
  if (type === "boolean") return "bool";
  if (type === "json") return "json";
  if (/^(tinyint|smallint|int)\b/.test(type)) return "int";
  return "text";
}

const TABLES = new Map<string, Column[]>(
  (Object.values(schema) as unknown[])
    .filter((v): v is MySqlTable => is(v, MySqlTable))
    .map((t) => {
      const config = getTableConfig(t);
      // Generated columns (time_entries.is_running) are worked out by the database.
      return [config.name, config.columns.filter((c) => !c.generated)];
    }),
);

/** A table's stored columns, in schema order. */
export function storedColumns(table: string): Column[] {
  const columns = TABLES.get(table);
  if (!columns) throw new Error(`No table ${table} in the schema`);
  return columns;
}

/**
 * An instant as ISO UTC with milliseconds, from a Date, an ISO string, MySQL's
 * "2026-12-19 20:13:27.891" (UTC) or Postgres's "2026-12-19 20:13:27.891234+00".
 */
export function toInstantIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  let text = String(value).trim().replace(" ", "T");
  text = text.replace(/([+-]\d\d)$/, "$1:00");
  if (!/(Z|[+-]\d\d:?\d\d)$/.test(text)) text += "Z";
  // JS keeps milliseconds; Postgres has microseconds. Cut, as a JS Date would.
  text = text.replace(/(\.\d{3})\d+/, "$1");
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) throw new Error(`Not a time: ${String(value)}`);
  return date.toISOString();
}

function truthy(value: unknown): boolean {
  return value === true || value === 1 || value === "1" || value === "true" || value === "t";
}

/**
 * Where a raw row comes from. "mysql": what mysql2 returns (JSON columns already parsed, times
 * and big numbers as text). "text": Postgres with every column read as `::text`.
 */
export type RawSource = "mysql" | "text";

/** One value in portable form. */
export function portableValue(kind: ValueKind, value: unknown, from: RawSource = "mysql"): unknown {
  if (value === null || value === undefined) return null;
  switch (kind) {
    case "instant":
      return toInstantIso(value);
    case "day":
      return value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
    case "bool":
      return truthy(value);
    case "json":
      return from === "text" ? JSON.parse(String(value)) : value;
    case "int":
      return Number(value);
    case "text":
      return typeof value === "bigint" ? value.toString() : String(value);
  }
}

/** One portable value as MySQL takes it. */
export function mysqlValue(kind: ValueKind, value: unknown): unknown {
  if (value === null || value === undefined) return null;
  switch (kind) {
    case "instant":
      return toInstantIso(value).replace("T", " ").replace("Z", "");
    case "day":
      return String(value).slice(0, 10);
    case "bool":
      return truthy(value) ? 1 : 0;
    case "json":
      return JSON.stringify(value);
    case "int":
      return Number(value);
    case "text":
      return String(value);
  }
}

/** A database row in portable form, keyed by column name. */
export function portableRow(
  columns: Column[],
  raw: Record<string, unknown>,
  from: RawSource = "mysql",
): BackupRow {
  const row: BackupRow = {};
  for (const c of columns) row[c.name] = portableValue(kindOf(c), raw[c.name], from);
  return row;
}

/** The columns a portable row fills (a backup from an older version may have fewer). */
export function columnsOf(table: string, row: BackupRow): Column[] {
  const columns = storedColumns(table);
  const known = new Set(columns.map((c) => c.name));
  const unknown = Object.keys(row).filter((k) => !known.has(k) && k !== "is_running");
  if (unknown.length) throw new Error(`${table}: unknown column(s) ${unknown.join(", ")}`);
  return columns.filter((c) => c.name in row);
}

/** A portable row's values for INSERT, in `columns` order. */
export function mysqlRow(columns: Column[], row: BackupRow): unknown[] {
  return columns.map((c) => mysqlValue(kindOf(c), row[c.name]));
}

/** "122.4500000000" and 122.45 are the same number. */
function decimal(text: string) {
  return text.includes(".") ? text.replace(/\.?0+$/, "") : text;
}

/**
 * One comparable form for a value from any backup (times as instants, numbers as trimmed
 * decimals, object keys sorted), for checking a restore value by value.
 */
export function comparable(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" && /^\d{4}-\d\d-\d\d[ T]\d\d:\d\d/.test(value)) {
    try {
      return toInstantIso(value);
    } catch {
      return value;
    }
  }
  if (typeof value === "boolean") return String(value);
  if (typeof value === "number" || typeof value === "bigint") return decimal(String(value));
  if (typeof value === "string" && /^-?\d+\.\d+$/.test(value)) return decimal(value);
  if (Array.isArray(value)) return value.map(comparable);
  if (typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value as object)
        .sort()
        .map((k) => [k, comparable((value as Record<string, unknown>)[k])]),
    );
  }
  return value;
}

/** True when both lists hold the same rows (any order), compared on `columns`. */
export function sameRows(columns: string[], a: BackupRow[], b: BackupRow[]): boolean {
  const key = (r: BackupRow) => JSON.stringify(columns.map((c) => comparable(r[c])));
  const left = a.map(key).sort();
  const right = b.map(key).sort();
  return left.length === right.length && left.every((x, i) => x === right[i]);
}
