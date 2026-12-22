import { existsSync, readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { config } from "dotenv";
import mysql from "mysql2/promise";
import { isOwnBackupPath, resolveBackupDir } from "../src/lib/backup-files";

/**
 * After a run, undoes what the tests leave behind on your account:
 * - the sessions they signed in with (they never sign out), so Settings → Security lists only
 *   real devices. Only user agents carrying the tests' " PixDeskE2E" marker (playwright.config.ts);
 * - the backups e2e/backups.spec.ts took (by id, row and file), so they don't push your own
 *   backups out of the newest 30.
 */
export default async function globalTeardown() {
  config({ path: ".env.local", quiet: true });
  const url = process.env.DATABASE_URL;
  if (!url?.startsWith("mysql://")) return;
  const conn = await mysql.createConnection({ uri: url });
  try {
    await conn.query("delete from sessions where user_agent like '%PixDeskE2E%'");
    // Attempts the tests made count against you too: a stopped run could leave you waiting.
    await conn.query("delete from rate_limits");

    const list = "test-results/created-backups.txt";
    const ids = existsSync(list)
      ? readFileSync(list, "utf8")
          .split(/\s+/)
          .filter((x) => /^[0-9a-f-]{36}$/i.test(x))
      : [];
    const dir = resolveBackupDir(process.env.BACKUP_DIR, false, process.cwd());
    for (const id of ids) {
      const [rows] = await conn.query(
        "select owner_id, path from backups where id = ? and kind = 'manual'",
        [id],
      );
      const row = (rows as { owner_id: string; path: string }[])[0];
      if (!row) continue;
      if (dir && isOwnBackupPath(row.path, row.owner_id)) {
        const full = resolve(dir, ...row.path.split("/"));
        if (full.startsWith(dir + sep)) await rm(full, { force: true });
      }
      await conn.query("delete from backups where id = ?", [id]);
    }
  } finally {
    await conn.end();
  }
}
