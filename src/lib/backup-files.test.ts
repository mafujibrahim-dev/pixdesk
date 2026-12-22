import { describe, expect, it } from "vitest";
import { backupFileName, backupPath, backupsToKeep, isOwnBackupPath } from "./backup-files";

const OWNER = "0b9d8f3e-2c4a-4e6b-8a1d-5f7e9c3b2a01";

describe("backup file names and paths", () => {
  it("names a file from the backup's time", () => {
    expect(backupFileName("2026-12-22T03:32:01.728Z", "auto")).toBe(
      "2026-12-22T03-32-01-728Z-auto.json.gz",
    );
    expect(() => backupFileName("yesterday", "auto")).toThrow();
  });

  it("accepts only this owner's own backup paths", () => {
    const good = backupPath(OWNER, backupFileName("2026-12-22T03:32:01.728Z", "manual"));
    expect(isOwnBackupPath(good, OWNER)).toBe(true);
    // The names Supabase Storage used are the same, so copied rows stay valid.
    expect(isOwnBackupPath(`${OWNER}/2026-12-17T18-20-11-004Z-auto.json.gz`, OWNER)).toBe(true);
    expect(isOwnBackupPath(good, "11111111-2222-4333-8444-555555555555")).toBe(false);
    expect(isOwnBackupPath(`${OWNER}/../${OWNER}/x.json.gz`, OWNER)).toBe(false);
    expect(isOwnBackupPath(`${OWNER}/2026-12-22T03-32-01-728Z-auto.json.gz/..`, OWNER)).toBe(false);
    expect(isOwnBackupPath(`${OWNER}\\..\\secret.json.gz`, OWNER)).toBe(false);
    expect(isOwnBackupPath(`../${OWNER}/2026-12-22T03-32-01-728Z-auto.json.gz`, OWNER)).toBe(false);
    expect(isOwnBackupPath(`${OWNER}/notes.txt`, OWNER)).toBe(false);
  });
});

describe("which backups are kept", () => {
  const day = (iso: string, id = iso) => ({ id, createdAt: new Date(iso) });

  it("keeps the newest 30", () => {
    const items = Array.from({ length: 40 }, (_, i) =>
      day(new Date(Date.UTC(2026, 11, 1) + i * 3_600_000).toISOString()),
    );
    const keep = backupsToKeep(items, new Date("2026-12-02T12:00:00Z"));
    // All 40 are in December: the newest 30, plus the month's first (the oldest).
    expect(keep.size).toBe(31);
    expect(keep.has(items[0]!.id)).toBe(true);
    expect(keep.has(items[1]!.id)).toBe(false);
    expect(keep.has(items[39]!.id)).toBe(true);
  });

  it("keeps the first backup of each of the last 12 months, by the Dhaka calendar", () => {
    const now = new Date("2027-06-15T06:00:00Z");
    const items = [
      // 31 Dec 2026, 19:00 UTC is already 1 Jan 2027 in Dhaka: January's first.
      day("2026-12-31T19:00:00Z", "jan-first"),
      day("2027-01-20T06:00:00Z", "jan-later"),
      day("2026-07-02T06:00:00Z", "jul-2026"), // 12th month back: kept
      day("2026-06-02T06:00:00Z", "jun-2026"), // 13th: not
      ...Array.from({ length: 30 }, (_, i) =>
        day(`2027-06-${String((i % 14) + 1).padStart(2, "0")}T0${i % 10}:00:00Z`, `jun-${i}`),
      ),
    ];
    const keep = backupsToKeep(items, now);
    expect(keep.has("jan-first")).toBe(true);
    expect(keep.has("jan-later")).toBe(false);
    expect(keep.has("jul-2026")).toBe(true);
    expect(keep.has("jun-2026")).toBe(false);
  });
});
