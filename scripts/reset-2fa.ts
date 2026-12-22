/**
 * Lost your phone? Removes every authenticator from your account (the tests' "e2e" one too) and
 * signs every device out. Your next sign-in shows a new QR code to scan.
 *
 *   Double-click scripts/reset-2fa.cmd   (or pnpm owner:reset-2fa)
 *
 * Asks you to type your email to confirm. Afterwards, run scripts/setup-e2e.cmd again if you use
 * the browser tests. After go-live this needs cPanel → Remote MySQL to let this PC in.
 */
import { eq } from "drizzle-orm";
import { connect, requireEnv, schema as s } from "./lib";
import { ask } from "./prompt";

async function main() {
  const email = requireEnv("ALLOWED_EMAIL").trim().toLowerCase();
  const { db, end } = connect();
  try {
    const [owner] = await db.select().from(s.users).where(eq(s.users.email, email));
    if (!owner) throw new Error("No account for ALLOWED_EMAIL. Run pnpm owner:create first.");
    const factors = await db
      .select({ name: s.authFactors.name })
      .from(s.authFactors)
      .where(eq(s.authFactors.ownerId, owner.id));
    console.log(
      `\n  This removes ${factors.length} authenticator(s): ${factors.map((f) => `"${f.name}"`).join(", ") || "none"}`,
    );
    console.log("  and signs out every device. Your next sign-in shows a new QR code.\n");
    const typed = await ask(`  Type ${email} to go on: `);
    if (typed.trim().toLowerCase() !== email)
      throw new Error("The email didn't match. Nothing was changed.");
    await db.transaction(async (tx) => {
      await tx.delete(s.sessions).where(eq(s.sessions.ownerId, owner.id));
      await tx.delete(s.authFactors).where(eq(s.authFactors.ownerId, owner.id));
    });
    console.log("\n  ✓ Done. Sign in with your password, then scan the new QR code.\n");
  } finally {
    await end();
  }
}

main().catch((err: unknown) => {
  console.error(`\n  ✗ ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
