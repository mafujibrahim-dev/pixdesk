/**
 * Backup files in a folder (BACKUP_DIR): names, the path check, and which ones to keep. Pure,
 * so the app, the scripts and the tests share it.
 */
import { resolve } from "node:path";
import { localDateKey } from "./time";

/**
 * The backup folder: BACKUP_DIR, else backups/app in the project, except in production, where
 * a folder inside the app would be wiped by the next deploy (then: null, no backups).
 */
export function resolveBackupDir(configured: string | undefined, production: boolean, cwd: string) {
  if (configured) return resolve(configured);
  return production ? null : resolve(cwd, "backups", "app");
}

/** The newest this many are always kept. */
export const KEEP_NEWEST = 30;
/** Plus the first backup of each of the last this many months (this month included). */
export const KEEP_MONTHS = 12;

const STAMP = /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z$/;
const NAME = /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z-(auto|manual)\.json\.gz$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** "2026-12-22T03-32-01-728Z-auto.json.gz", from the backup's own time. */
export function backupFileName(takenAt: string, kind: "auto" | "manual"): string {
  const stamp = takenAt.replace(/[:.]/g, "-");
  if (!STAMP.test(stamp)) throw new Error(`Not a backup time: ${takenAt}`);
  return `${stamp}-${kind}.json.gz`;
}

/** Where a backup lives inside the folder: "<owner id>/<file name>" (also what the database keeps). */
export function backupPath(ownerId: string, name: string): string {
  return `${ownerId}/${name}`;
}

/**
 * True only for one of this owner's backup paths, exactly as we name them: no "..", no other
 * folders, no other owner's files.
 */
export function isOwnBackupPath(path: string, ownerId: string): boolean {
  const [owner, name, ...rest] = path.split("/");
  return rest.length === 0 && owner === ownerId && UUID.test(owner) && NAME.test(name ?? "");
}

/** The ids to keep: the newest 30, and the first backup of each of the last 12 months (Dhaka). */
export function backupsToKeep(
  items: { id: string; createdAt: Date }[],
  now: Date = new Date(),
): Set<string> {
  const newestFirst = [...items].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const keep = new Set(newestFirst.slice(0, KEEP_NEWEST).map((x) => x.id));
  const [year, month] = localDateKey(now).split("-").map(Number) as [number, number];
  const months = new Set<string>();
  for (let i = 0; i < KEEP_MONTHS; i++) {
    const total = year * 12 + (month - 1) - i;
    months.add(`${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`);
  }
  const firstOfMonth = new Map<string, { id: string; at: number }>();
  for (const x of items) {
    const key = localDateKey(x.createdAt).slice(0, 7);
    if (!months.has(key)) continue;
    const seen = firstOfMonth.get(key);
    if (!seen || x.createdAt.getTime() < seen.at)
      firstOfMonth.set(key, { id: x.id, at: x.createdAt.getTime() });
  }
  for (const { id } of firstOfMonth.values()) keep.add(id);
  return keep;
}
