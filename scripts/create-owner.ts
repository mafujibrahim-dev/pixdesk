/**
 * One-time setup: creates the single owner account and its default settings.
 *
 *   pnpm owner:create
 *
 * - Stores ALLOWED_EMAIL in private.app_config (read by the sign-up guard hook).
 * - Creates the Supabase user if missing. You type the password here; it is never
 *   written to disk or logs.
 * - Inserts default settings, lead sources and project statuses (safe to re-run).
 *
 * 2FA is set up in the browser on first sign-in.
 */
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { sql as dsql } from "drizzle-orm";
import { adminClient, connect, findUserId, requireEnv, schema } from "./lib";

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

/** Prompts without echoing what is typed. */
function askHidden(question: string): Promise<string> {
  let muted = false;
  const output = new Writable({
    write(chunk, _enc, cb) {
      if (!muted) process.stdout.write(chunk);
      cb();
    },
  });
  const rl = createInterface({ input: process.stdin, output, terminal: true });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write("\n");
      resolve(answer);
    });
    muted = true;
  });
}

async function main() {
  const email = requireEnv("ALLOWED_EMAIL").trim().toLowerCase();
  const { sql, db } = connect();

  try {
    await sql`
      INSERT INTO private.app_config (key, value) VALUES ('allowed_email', ${email})
      ON CONFLICT (key) DO UPDATE SET value = excluded.value`;
    console.log("✓ Sign-up guard set to the allowed email");

    let userId = await findUserId(email);
    if (userId) {
      console.log("✓ Owner account already exists");
    } else {
      const password = await askHidden("Choose a password (min 12 characters): ");
      if (password.length < 12) throw new Error("Password must be at least 12 characters.");
      const confirm = await askHidden("Type it again: ");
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

    await db
      .insert(schema.settings)
      .values({ ownerId: userId, businessEmail: email })
      .onConflictDoNothing();

    await db
      .insert(schema.leadSources)
      .values(LEAD_SOURCES.map((name, i) => ({ ownerId: userId, name, sortOrder: i })))
      .onConflictDoNothing();

    await db
      .insert(schema.projectStatuses)
      .values(PROJECT_STATUSES.map((s, i) => ({ ownerId: userId, ...s, sortOrder: i })))
      .onConflictDoNothing();

    const [{ count } = { count: 0 }] = await db
      .select({ count: dsql<number>`count(*)::int` })
      .from(schema.leadSources);
    console.log(`✓ Defaults ready (${count} lead sources, ${PROJECT_STATUSES.length} statuses)`);
    console.log("\nNext: pnpm dev, sign in, and scan the 2FA QR code.");
  } finally {
    await sql.end();
  }
}

main().catch((err: unknown) => {
  console.error("✗", err instanceof Error ? err.message : err);
  process.exit(1);
});
