/**
 * Your account: creates it the first time, and sets a new password whenever you run it again
 * (forgot your password? Double-click scripts/create-account.cmd).
 *
 *   pnpm owner:create
 *
 * - The account is ALLOWED_EMAIL. You type the password here (shown as *); it is never saved or
 *   logged, only its bcrypt hash is stored. A new password signs out every device.
 * - Inserts default settings, lead sources and project statuses (safe to re-run).
 *
 * 2FA: a sign-in without an authenticator shows a QR code to scan.
 */
import { appendFileSync } from "node:fs";
import { eq, sql as dsql } from "drizzle-orm";
import { hashPassword, passwordProblem, PASSWORD_MIN_LENGTH } from "../src/lib/auth/password";
import { connect, requireEnv, schema } from "./lib";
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
    const [existing] = await db.select().from(schema.users).where(eq(schema.users.email, email));
    const ownerId = existing?.id ?? crypto.randomUUID();
    if (!existing) {
      await db.insert(schema.users).values({ id: ownerId, email });
      console.log("✓ Account created");
    } else {
      console.log("✓ Your account exists");
    }

    const keepCurrent = Boolean(existing?.passwordHash);
    const prompt = keepCurrent
      ? `New password (min ${PASSWORD_MIN_LENGTH} characters), or just Enter to keep the current one: `
      : `Choose a password (min ${PASSWORD_MIN_LENGTH} characters): `;
    log("asking for password");
    const password = await askHidden(prompt);
    log(`first entry received (${password.length} characters)`);
    if (password || !keepCurrent) {
      const problem = passwordProblem(password);
      if (problem === "short")
        throw new Error(`The password needs at least ${PASSWORD_MIN_LENGTH} characters.`);
      if (problem === "long") throw new Error("The password is too long (72 bytes at most).");
      const confirm = await askHidden("Type it again: ");
      log(`second entry received (${confirm.length} characters)`);
      if (confirm !== password) throw new Error("Passwords do not match.");
      await db
        .update(schema.users)
        .set({ passwordHash: await hashPassword(password), passwordChangedAt: new Date() })
        .where(eq(schema.users.id, ownerId));
      // A new password ends every signed-in device.
      await db.delete(schema.sessions).where(eq(schema.sessions.ownerId, ownerId));
      console.log("✓ Password set; every device was signed out");
    } else {
      console.log("✓ Password unchanged");
    }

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
    console.log("\nNext: pnpm dev and sign in (a first sign-in shows the 2FA QR code to scan).");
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
