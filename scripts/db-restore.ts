/**
 * pnpm db:backup [file]                 Saves a backup of your account to a local file
 *                                       (default: backups/pixdesk-backup-<time>.json.gz).
 * pnpm db:restore <file>                Restores a backup (.json, .json.gz, or the weekly
 *                                       encrypted copy .json.gz.enc) into an account that has no
 *                                       clients, projects or money yet.
 * pnpm db:restore <file> --replace      Replaces everything in the account. Asks you to type the
 *                                       account email and saves a local backup first.
 * pnpm db:restore <file> --dry-run      Does the whole restore in a transaction (replacing what
 *                                       is there, if anything), checks every value, then rolls
 *                                       back. Changes nothing, on any account.
 *
 * The account is the one for ALLOWED_EMAIL. Vault secrets come back encrypted: the same
 * VAULT_KEY is needed to read them. Backups taken on Postgres (version 1) restore here too.
 */
import { resolve } from "node:path";
import { mysqlMigrationsFor } from "../src/lib/backup-format";
import { connect, findUserId, requireEnv } from "./lib";
import { ask } from "./prompt";
import { dump, load, migrations, restoreInto, rowsInUse, save } from "./restore-core";

const stamp = () => new Date().toISOString().replace(/[:.]/g, "-");

async function ownerOf() {
  const email = requireEnv("ALLOWED_EMAIL");
  const id = await findUserId(email);
  if (!id) throw new Error("No account exists for ALLOWED_EMAIL. Run pnpm owner:create first.");
  return { email, id };
}

async function backupCmd(out?: string) {
  const owner = await ownerOf();
  const { pool, end } = connect();
  try {
    const file = await dump(pool, owner.id);
    const path = resolve(out ?? `backups/pixdesk-backup-${stamp()}.json.gz`);
    save(file, path);
    const rows = Object.values(file.counts).reduce((a, b) => a + (b ?? 0), 0);
    console.log(`✓ Saved ${rows} rows to ${path}`);
  } finally {
    await end();
  }
}

async function restoreCmd(path: string, replace: boolean, dryRun: boolean) {
  const file = load(resolve(path));
  const owner = await ownerOf();
  const { pool, end } = connect();
  try {
    const have = await migrations(pool);
    const need = mysqlMigrationsFor(file);
    // An older backup restores into a newer database (new columns get their defaults; a
    // column the database no longer has is refused, and every value is compared anyway).
    if (need === null || need > have) {
      throw new Error(
        need === null
          ? `This backup is from an older Postgres version (${file.migrations} migrations) that MySQL can't take.`
          : `The backup needs ${need} database migrations, this database has ${have}. ` +
              "Run pnpm db:migrate first.",
      );
    }
    // A dry run always rolls back, so it may replace what's there to test the whole restore.
    if (!dryRun && !replace && (await rowsInUse(pool, owner.id)) > 0) {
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
      save(await dump(pool, owner.id), safety);
      console.log(`✓ Saved the current data first: ${safety}`);
    }
    const restored = await restoreInto(pool, file, owner, dryRun);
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
    await end();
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
