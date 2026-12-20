/**
 * One-time setup: creates the single owner account and its default settings.
 *
 *   pnpm owner:create
 *
 * - Creates the Supabase user if missing (sign-in stays on Supabase until step M2 of
 *   docs/plans/mysql-migration.md). You type the password here; it is never written to
 *   disk or logs.
 * - Adds the owner row to the MySQL users table, with the Supabase user's id.
 * - Inserts default settings, lead sources and project statuses (safe to re-run).
 *
 * 2FA is set up in the browser on first sign-in.
 */
import { appendFileSync } from "node:fs";
import { eq, sql as dsql } from "drizzle-orm";
import { adminClient, connect, findUserId, requireEnv, schema } from "./lib";
import { askHidden } from "./prompt";

const LEAD_SOURCES = [
  "Upwork",
  "Fiverr",
  "LinkedIn",
  "Referral",
  "Cold outreach",
  "Facebook",
  "Website",
  "Other",
];

const PROJECT_STATUSES: { name: string; color: string; isClosed: boolean }[] = [
  { name: "Not started", color: "slate", isClosed: false },
  { name: "In progress", color: "blue", isClosed: false },
  { name: "Waiting on client", color: "amber", isClosed: false },
  { name: "On hold", color: "violet", isClosed: false },
  { name: "Completed", color: "green", isClosed: true },
  { name: "Cancelled", color: "red", isClosed: true },
];

/** Records each step in create-owner.log (git-ignored) so a failed run can be diagnosed. Never logs the password. */
function log(step: string) {
  appendFileSync("create-owner.log", `${new Date().toISOString()} ${step}\n`, "utf8");
}

async function main() {
  log("start");
  const email = requireEnv("ALLOWED_EMAIL").trim().toLowerCase();
  const { db, end } = connect();
  const keep = { set: { id: dsql`id` } };

  try {
    let userId = await findUserId(email);
    if (userId) {
      console.log("✓ Owner account already exists");
    } else {
      log("owner missing, asking for password");
      const password = await askHidden("Choose a password (min 12 characters): ");
      log(`first entry received (${password.length} characters)`);
      if (password.length < 12) throw new Error("Password must be at least 12 characters.");
      const confirm = await askHidden("Type it again: ");
      log(`second entry received (${confirm.length} characters)`);
      if (confirm !== password) throw new Error("Passwords do not match.");

      const { data, error } = await adminClient().auth.admin.createUser({
        email,
        password,
        email_confirm: true,
      });
      if (error || !data.user) throw error ?? new Error("Could not create user.");
      userId = data.user.id;
      console.log("✓ Owner account created");
    }

    const ownerId = userId;
    const [known] = await db
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(eq(schema.users.id, ownerId));
    if (!known) await db.insert(schema.users).values({ id: ownerId, email });
    console.log("✓ Owner row in the database");

    await db
      .insert(schema.settings)
      .values({ ownerId, businessEmail: email })
      .onDuplicateKeyUpdate({ set: { ownerId: dsql`owner_id` } });

    await db
      .insert(schema.leadSources)
      .values(LEAD_SOURCES.map((name, i) => ({ ownerId, name, sortOrder: i })))
      .onDuplicateKeyUpdate(keep);

    await db
      .insert(schema.projectStatuses)
      .values(PROJECT_STATUSES.map((s, i) => ({ ownerId, ...s, sortOrder: i })))
      .onDuplicateKeyUpdate(keep);

    const [{ count } = { count: 0 }] = await db
      .select({ count: dsql<number>`count(*)`.mapWith(Number) })
      .from(schema.leadSources)
      .where(eq(schema.leadSources.ownerId, ownerId));
    console.log(`✓ Defaults ready (${count} lead sources, ${PROJECT_STATUSES.length} statuses)`);
    log("done: owner and defaults ready");
    console.log("\nNext: pnpm dev, sign in, and scan the 2FA QR code.");
  } finally {
    await end();
  }
}

main().catch((err: unknown) => {
  const msg = err instanceof Error ? err.message : String(err);
  log(`error: ${msg}`);
  console.error("✗", msg);
  process.exit(1);
});
