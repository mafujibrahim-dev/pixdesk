/**
 * Fills in the database URLs and allowed email in .env.local.
 *
 *   pnpm env:setup
 *
 * Asks for:
 *  1. the Transaction pooler connection string, copied as-is from Supabase > Connect
 *  2. the database password (hidden; never printed or logged)
 *  3. the email you will sign in with
 * Then writes DATABASE_URL, DIRECT_DATABASE_URL and ALLOWED_EMAIL and tests the connection.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import postgres from "postgres";
import { z } from "zod";
import { buildDbUrls, upsertEnv } from "./env-file";
import { ask, askHidden } from "./prompt";

const ENV_PATH = ".env.local";

async function testConnection(url: string): Promise<string | null> {
  const sql = postgres(url, { prepare: false, max: 1, connect_timeout: 15 });
  try {
    await sql`select 1`;
    return null;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // Never echo the URL (it contains the password).
    return msg.replaceAll(url, "<connection string>");
  } finally {
    await sql.end({ timeout: 5 });
  }
}

async function main() {
  console.log("PixDesk setup: database connection and allowed email\n");
  console.log("In Supabase, open your project > Connect > Direct > Transaction pooler,");
  console.log("and copy the connection string exactly as shown (keep [YOUR-PASSWORD] in it).\n");

  const copied = await ask("1. Paste the connection string: ");
  const password = await askHidden("2. Database password (hidden while you type): ");
  const urls = buildDbUrls(copied, password);

  const emailInput = await ask("3. Email you will sign in with: ");
  const email = z.email().parse(emailInput.toLowerCase());

  process.stdout.write("\nTesting the database connection… ");
  const error = await testConnection(urls.direct);
  if (error) {
    console.log("failed.");
    console.log(`  ${error}`);
    console.log(
      "  Nothing was saved. If it says 'password authentication failed', reset the database " +
        "password in Supabase and run this again.",
    );
    process.exit(1);
  }
  console.log("OK");

  const before = existsSync(ENV_PATH) ? readFileSync(ENV_PATH, "utf8") : "";
  const after = upsertEnv(before, {
    DATABASE_URL: urls.pooled,
    DIRECT_DATABASE_URL: urls.direct,
    ALLOWED_EMAIL: email,
  });
  writeFileSync(ENV_PATH, after, "utf8");
  console.log(`✓ Saved DATABASE_URL, DIRECT_DATABASE_URL and ALLOWED_EMAIL to ${ENV_PATH}`);
  console.log("\nAll done. Go back to Claude and say continue.");
}

main().catch((err: unknown) => {
  const msg =
    err instanceof z.ZodError
      ? "That email address isn't valid."
      : err instanceof Error
        ? err.message
        : String(err);
  console.error(`\n✗ ${msg}\n  Nothing was saved. Run pnpm env:setup to try again.`);
  process.exit(1);
});
