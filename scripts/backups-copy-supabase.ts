/**
 * One-time move (MySQL plan, step M3): copies your backup files from Supabase Storage into the
 * backup folder (BACKUP_DIR, or backups/app in the project), so Settings → Data keeps your history.
 *
 *   pnpm backups:copy-supabase --dry-run   Shows what would be copied.
 *   pnpm backups:copy-supabase             Copies.
 *
 * Reads NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (nothing in Supabase changes).
 * Each file is checked after copying (it unzips to a PixDesk backup of the right size). Extra
 * automatic copies of one Dhaka day (the M2 bug made 11 on 2026-12-22) aren't copied: only that
 * day's newest, and their rows are removed.
 */
import { mkdir, rename, stat, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { eq, inArray } from "drizzle-orm";
import { gunzipSync, strFromU8 } from "fflate";
import { isOwnBackupPath, resolveBackupDir } from "../src/lib/backup-files";
import { BACKUP_FORMAT } from "../src/lib/backup-format";
import { localDateKey } from "../src/lib/time";
import { connect, findUserId, requireEnv, schema as s } from "./lib";

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const url = requireEnv("NEXT_PUBLIC_SUPABASE_URL").replace(/\/$/, "");
  const key = requireEnv("SUPABASE_SERVICE_ROLE_KEY");
  const ownerId = await findUserId(requireEnv("ALLOWED_EMAIL"));
  if (!ownerId) throw new Error("No account for ALLOWED_EMAIL.");
  const dir = resolveBackupDir(process.env.BACKUP_DIR, false, process.cwd())!;
  console.log(`Backup folder: ${dir}`);

  const { db, end } = connect();
  try {
    const rows = await db.select().from(s.backups).where(eq(s.backups.ownerId, ownerId));
    // One automatic backup per Dhaka day: the newest. Manual ones are all kept.
    const newestAuto = new Map<string, (typeof rows)[number]>();
    for (const r of rows.filter((x) => x.kind === "auto")) {
      const d = localDateKey(r.createdAt);
      const seen = newestAuto.get(d);
      if (!seen || r.createdAt > seen.createdAt) newestAuto.set(d, r);
    }
    const copy = rows.filter(
      (r) => r.kind !== "auto" || newestAuto.get(localDateKey(r.createdAt)) === r,
    );
    const extra = rows.filter((r) => !copy.includes(r));
    console.log(
      `${rows.length} backups listed: ${copy.length} to copy, ${extra.length} extra copies skipped.`,
    );

    let copied = 0;
    for (const r of copy) {
      if (!isOwnBackupPath(r.path, ownerId)) throw new Error(`Unexpected path: ${r.path}`);
      const full = resolve(dir, ...r.path.split("/"));
      if (!full.startsWith(dir + sep)) throw new Error(`Unexpected path: ${r.path}`);
      if (
        await stat(full).then(
          () => true,
          () => false,
        )
      ) {
        console.log(`  - ${r.path.split("/")[1]} already here`);
        continue;
      }
      if (dryRun) {
        console.log(`  would copy ${r.path.split("/")[1]} (${r.sizeBytes} bytes)`);
        continue;
      }
      const res = await fetch(`${url}/storage/v1/object/backups/${r.path}`, {
        headers: { Authorization: `Bearer ${key}`, apikey: key },
      });
      if (!res.ok) throw new Error(`Download failed for ${r.path}: HTTP ${res.status}`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      // Check before keeping it: the right size, and it unzips to a PixDesk backup.
      if (bytes.length !== r.sizeBytes)
        throw new Error(`${r.path}: ${bytes.length} bytes, expected ${r.sizeBytes}`);
      const parsed = JSON.parse(strFromU8(gunzipSync(bytes))) as { format?: string };
      if (parsed.format !== BACKUP_FORMAT) throw new Error(`${r.path} isn't a PixDesk backup`);
      await mkdir(dirname(full), { recursive: true, mode: 0o700 });
      const temp = `${full}.${crypto.randomUUID()}.tmp`;
      await writeFile(temp, bytes, { mode: 0o600, flag: "wx" });
      await rename(temp, full);
      copied += 1;
      console.log(`  ✓ ${r.path.split("/")[1]}`);
    }
    if (!dryRun && extra.length) {
      await db.delete(s.backups).where(
        inArray(
          s.backups.id,
          extra.map((x) => x.id),
        ),
      );
    }
    console.log(
      dryRun
        ? "✓ Dry run: nothing was copied or changed."
        : `✓ Copied ${copied} file(s); removed ${extra.length} extra row(s) from the list.`,
    );
  } finally {
    await end();
  }
}

main().catch((err: unknown) => {
  console.error(`✗ ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
