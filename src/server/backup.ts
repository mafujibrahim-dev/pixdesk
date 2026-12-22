import "server-only";
import { createClient as createSupabase } from "@supabase/supabase-js";
import { and, desc, eq, isNull, lt, or, sql } from "drizzle-orm";
import { gunzipSync, gzipSync, strToU8, zipSync } from "fflate";
import {
  BACKUP_FORMAT,
  BACKUP_TABLES,
  BACKUP_VERSION,
  csvTable,
  toCsv,
  type BackupFile,
} from "@/lib/backup-format";
import { portableRow, storedColumns } from "@/lib/backup-rows";
import { publicEnv } from "@/lib/env";
import { serverEnv } from "@/lib/server-env";
import { db, schema as s, matched } from "./core";

const BUCKET = "backups";
const KEEP = 30;

/** Every row of yours, exactly as stored (vault values stay ciphertext). */
export async function buildBackup(ownerId: string, now = new Date()): Promise<BackupFile> {
  const tables: BackupFile["tables"] = {};
  const counts: BackupFile["counts"] = {};
  // One table at a time keeps memory and connections modest; the account is small.
  for (const name of BACKUP_TABLES) {
    const columns = storedColumns(name);
    const [raw] = (await db.execute(
      sql`select ${sql.join(
        columns.map((c) => sql.identifier(c.name)),
        sql`, `,
      )} from ${sql.identifier(name)} where owner_id = ${ownerId} order by created_at, id`,
    )) as unknown as [Record<string, unknown>[]];
    tables[name] = raw.map((r) => portableRow(columns, r));
    counts[name] = raw.length;
  }
  const [[m]] = (await db.execute(
    sql`select count(*) as n from __drizzle_migrations`,
  )) as unknown as [{ n: number | string }[]];
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    migrations: Number(m?.n ?? 0),
    takenAt: now.toISOString(),
    ownerId,
    counts,
    tables,
  };
}

export const backupJson = (file: BackupFile) => JSON.stringify(file);

/** One CSV per table in a ZIP. Money as decimals with currency, times in Dhaka, no secrets. */
export async function buildCsvZip(ownerId: string): Promise<Uint8Array> {
  const file = await buildBackup(ownerId);
  const entries: Record<string, Uint8Array> = {};
  for (const name of BACKUP_TABLES) {
    const rows = file.tables[name] ?? [];
    if (name === "notifications") continue; // reminders only; not useful in a spreadsheet
    const { header, cells } = csvTable(rows);
    entries[`${name}.csv`] = strToU8(toCsv(header, cells));
  }
  return zipSync(entries, { level: 6 });
}

/* ------------------------------ Storage backups ------------------------------ */

function storage() {
  const key = serverEnv.SUPABASE_SERVICE_ROLE_KEY;
  const url = publicEnv.NEXT_PUBLIC_SUPABASE_URL;
  if (!key || !url) return null;
  return createSupabase(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  }).storage;
}

export const backupsAvailable = () =>
  Boolean(serverEnv.SUPABASE_SERVICE_ROLE_KEY && publicEnv.NEXT_PUBLIC_SUPABASE_URL);

async function ensureBucket(st: NonNullable<ReturnType<typeof storage>>) {
  const { data } = await st.getBucket(BUCKET);
  if (data) {
    if (data.public) throw new Error("The backups bucket must be private");
    return;
  }
  const { error } = await st.createBucket(BUCKET, { public: false });
  if (error && !/already exists/i.test(error.message)) throw error;
}

/** Writes a gzipped JSON backup to the private bucket and keeps the newest 30. */
export async function takeBackup(ownerId: string, kind: "auto" | "manual", now = new Date()) {
  const st = storage();
  if (!st) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set");
  await ensureBucket(st);
  const file = await buildBackup(ownerId, now);
  const body = gzipSync(strToU8(backupJson(file)), { level: 6 });
  const path = `${ownerId}/${file.takenAt.replace(/[:.]/g, "-")}-${kind}.json.gz`;
  const { error } = await st.from(BUCKET).upload(path, body, {
    contentType: "application/gzip",
    upsert: false,
  });
  if (error) throw error;
  const [row] = await db
    .insert(s.backups)
    .values({ ownerId, kind, path, sizeBytes: body.length, rowCounts: file.counts })
    .$returningId();

  // Keep the newest 30. Backup files are copies, not your data, so old ones are removed for good.
  // The backup is saved by now: if tidying up fails, it's tried again next time, and the
  // backup still counts (otherwise every page load would take another one).
  try {
    const old = await db
      .select({ id: s.backups.id, path: s.backups.path })
      .from(s.backups)
      .where(eq(s.backups.ownerId, ownerId))
      .orderBy(desc(s.backups.createdAt))
      // MySQL only takes OFFSET together with LIMIT.
      .limit(1000)
      .offset(KEEP);
    if (old.length) {
      await st.from(BUCKET).remove(old.map((o) => o.path));
      for (const o of old) await db.delete(s.backups).where(eq(s.backups.id, o.id));
    }
  } catch (err) {
    console.error("[backup] removing old backups failed", (err as Error).message);
  }
  return row!.id;
}

/**
 * The daily backup, from the page-load sync: the first sync of each Dhaka day claims the day
 * (compare-and-set on settings.backup_taken_on) and takes it. On failure the claim is undone,
 * so the next sync tries again.
 */
export async function dailyBackup(ownerId: string, today: string) {
  if (!backupsAvailable()) return;
  const claim = await db
    .update(s.settings)
    .set({ backupTakenOn: today })
    .where(
      and(
        eq(s.settings.ownerId, ownerId),
        or(isNull(s.settings.backupTakenOn), lt(s.settings.backupTakenOn, today)),
      ),
    );
  if (matched(claim) !== 1) return;
  try {
    await takeBackup(ownerId, "auto");
  } catch (err) {
    await db
      .update(s.settings)
      .set({ backupTakenOn: null })
      .where(and(eq(s.settings.ownerId, ownerId), eq(s.settings.backupTakenOn, today)));
    throw err;
  }
}

export type BackupItem = {
  id: string;
  kind: string;
  createdAt: Date;
  sizeBytes: number;
  rows: number;
};

export async function listBackups(ownerId: string): Promise<BackupItem[]> {
  const rows = await db
    .select({
      id: s.backups.id,
      kind: s.backups.kind,
      createdAt: s.backups.createdAt,
      sizeBytes: s.backups.sizeBytes,
      rowCounts: s.backups.rowCounts,
    })
    .from(s.backups)
    .where(eq(s.backups.ownerId, ownerId))
    .orderBy(desc(s.backups.createdAt));
  return rows.map(({ rowCounts, ...r }) => ({
    ...r,
    rows: Object.values((rowCounts ?? {}) as Record<string, number>).reduce((a, b) => a + b, 0),
  }));
}

/** The stored file for one of your backups (gzipped JSON), or null. */
export async function backupFile(ownerId: string, id: string) {
  const st = storage();
  if (!st) return null;
  const [row] = await db
    .select({ path: s.backups.path, createdAt: s.backups.createdAt })
    .from(s.backups)
    .where(and(eq(s.backups.ownerId, ownerId), eq(s.backups.id, id)));
  // The path is ours and starts with the owner id; never trust anything else.
  if (!row || !row.path.startsWith(`${ownerId}/`)) return null;
  const { data, error } = await st.from(BUCKET).download(row.path);
  if (error || !data) return null;
  const bytes = new Uint8Array(await data.arrayBuffer());
  gunzipSync(bytes); // throws if the file is damaged, before we hand it out
  return { bytes, name: row.path.split("/").pop()! };
}
