import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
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
import {
  backupFileName,
  backupPath,
  backupsToKeep,
  isOwnBackupPath,
  resolveBackupDir,
} from "@/lib/backup-files";
import { portableRow, storedColumns } from "@/lib/backup-rows";
import { serverEnv } from "@/lib/server-env";
import { db, schema as s, matched } from "./core";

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

/* ------------------------------ Backup files ------------------------------ */

/** The backup folder, or null when backups are off (production without BACKUP_DIR). */
export function backupDir(): string | null {
  return resolveBackupDir(
    serverEnv.BACKUP_DIR,
    process.env.NODE_ENV === "production",
    process.cwd(),
  );
}

export const backupsAvailable = () => backupDir() !== null;

/** The file for a stored path, or null when the path isn't one of this owner's backups. */
function fileFor(ownerId: string, path: string): string | null {
  const dir = backupDir();
  if (!dir || !isOwnBackupPath(path, ownerId)) return null;
  const full = resolve(dir, ...path.split("/"));
  // Belt and braces: whatever the path says, the file has to be inside the folder.
  return full.startsWith(dir + sep) ? full : null;
}

/** Writes a gzipped JSON backup to the folder and tidies up (see backupsToKeep). */
export async function takeBackup(ownerId: string, kind: "auto" | "manual", now = new Date()) {
  const dir = backupDir();
  if (!dir) throw new Error("BACKUP_DIR is not set");
  const file = await buildBackup(ownerId, now);
  const body = gzipSync(strToU8(backupJson(file)), { level: 6 });
  const path = backupPath(ownerId, backupFileName(file.takenAt, kind));
  const full = fileFor(ownerId, path)!;
  // Only your cPanel user can read the folder. A file is written under a temporary name and
  // renamed when complete, so a half-written one never shows up.
  await mkdir(dirname(full), { recursive: true, mode: 0o700 });
  const temp = `${full}.${randomUUID()}.tmp`;
  await writeFile(temp, body, { mode: 0o600, flag: "wx" });
  await rename(temp, full);
  const [row] = await db
    .insert(s.backups)
    .values({ ownerId, kind, path, sizeBytes: body.length, rowCounts: file.counts })
    .$returningId();

  // Backup files are copies, not your data: the ones not kept are removed for good.
  // The backup is saved by now: if tidying up fails, it's tried again next time, and the
  // backup still counts (otherwise every page load would take another one).
  try {
    await pruneBackups(ownerId, now);
  } catch (err) {
    console.error("[backup] removing old backups failed", (err as Error).message);
  }
  return row!.id;
}

async function pruneBackups(ownerId: string, now: Date) {
  const all = await db
    .select({ id: s.backups.id, path: s.backups.path, createdAt: s.backups.createdAt })
    .from(s.backups)
    .where(eq(s.backups.ownerId, ownerId));
  const keep = backupsToKeep(all, now);
  for (const old of all.filter((x) => !keep.has(x.id))) {
    const full = fileFor(ownerId, old.path);
    if (full) await rm(full, { force: true });
    await db.delete(s.backups).where(eq(s.backups.id, old.id));
  }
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
  /** False when the file isn't in the folder (removed by hand, or on another machine). */
  present: boolean;
};

export async function listBackups(ownerId: string): Promise<BackupItem[]> {
  const rows = await db
    .select({
      id: s.backups.id,
      kind: s.backups.kind,
      createdAt: s.backups.createdAt,
      sizeBytes: s.backups.sizeBytes,
      rowCounts: s.backups.rowCounts,
      path: s.backups.path,
    })
    .from(s.backups)
    .where(eq(s.backups.ownerId, ownerId))
    .orderBy(desc(s.backups.createdAt));
  return Promise.all(
    rows.map(async ({ rowCounts, path, ...r }) => {
      const full = fileFor(ownerId, path);
      const present = full
        ? await stat(full).then(
            (x) => x.isFile(),
            () => false,
          )
        : false;
      return {
        ...r,
        rows: Object.values((rowCounts ?? {}) as Record<string, number>).reduce((a, b) => a + b, 0),
        present,
      };
    }),
  );
}

async function pathOf(ownerId: string, id: string) {
  const [row] = await db
    .select({ path: s.backups.path })
    .from(s.backups)
    .where(and(eq(s.backups.ownerId, ownerId), eq(s.backups.id, id)));
  return row?.path ?? null;
}

/** Your newest backup whose file is here (gzipped JSON), or null. */
export async function newestBackupFile(ownerId: string) {
  const rows = await db
    .select({ id: s.backups.id, createdAt: s.backups.createdAt })
    .from(s.backups)
    .where(eq(s.backups.ownerId, ownerId))
    .orderBy(desc(s.backups.createdAt))
    .limit(5);
  for (const r of rows) {
    const file = await backupFile(ownerId, r.id).catch(() => null);
    if (file) return { ...file, createdAt: r.createdAt };
  }
  return null;
}

/** The stored file for one of your backups (gzipped JSON), or null. */
export async function backupFile(ownerId: string, id: string) {
  const path = await pathOf(ownerId, id);
  const full = path ? fileFor(ownerId, path) : null;
  if (!path || !full) return null;
  const bytes = await readFile(full).catch(() => null);
  if (!bytes) return null;
  gunzipSync(bytes); // throws if the file is damaged, before we hand it out
  return { bytes: new Uint8Array(bytes), name: path.split("/").pop()! };
}
