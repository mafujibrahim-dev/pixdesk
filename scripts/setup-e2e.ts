/**
 * One-time setup so the signed-in Playwright tests can log in without your phone.
 *
 * - Asks for your password (shown as *) and one code from your phone's authenticator.
 * - Adds a second authenticator named "e2e" to your account and verifies it.
 * - Saves E2E_PASSWORD and E2E_TOTP_SECRET to .env.test.local (git-ignored, this PC only).
 *
 * Run with --remove to delete the "e2e" authenticator and clear those two lines.
 * Double-click scripts/setup-e2e.cmd (or scripts/remove-e2e.cmd) so typing works.
 */
import { and, eq, isNotNull, ne } from "drizzle-orm";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { checkPassword } from "../src/lib/auth/password";
import { matchCode, newTotpSecret } from "../src/lib/auth/totp";
import { decrypt, encrypt } from "../src/lib/vault-crypto";
import { upsertEnv } from "./env-file";
import { connect, requireEnv, schema as s, vaultKeysFromEnv } from "./lib";
import { ask, askHidden } from "./prompt";

const FACTOR_NAME = "e2e";
const ENV_FILE = ".env.test.local";
const removing = process.argv.includes("--remove");

/** Quotes a value for a .env file so #, spaces and quotes survive. */
function envQuote(value: string): string {
  if (!value.includes("'")) return `'${value}'`;
  if (!value.includes('"')) return `"${value}"`;
  return `\`${value}\``;
}

function fail(message: string): never {
  console.error(`\n  ${message}\n`);
  process.exit(1);
}

async function main() {
  const email = requireEnv("ALLOWED_EMAIL").trim().toLowerCase();
  const keys = vaultKeysFromEnv();
  const { db, end } = connect();
  try {
    console.log(
      removing
        ? '\n  This removes the "e2e" authenticator from your account.\n'
        : "\n  This lets the automated tests sign in as you.\n" +
            "  Your password and a test authenticator key are saved in .env.test.local\n" +
            "  on this PC only (never committed). Remove them later with remove-e2e.cmd.\n",
    );
    const [owner] = await db.select().from(s.users).where(eq(s.users.email, email));
    if (!owner) fail("No account for ALLOWED_EMAIL. Run scripts/create-account.cmd first.");

    // Proof it's you: your password and one code from your phone.
    const password = await askHidden("  Your PixDesk password: ");
    if (!(await checkPassword(password, owner.passwordHash))) {
      fail("Email or password is incorrect. Nothing was changed.");
    }
    const phones = await db
      .select()
      .from(s.authFactors)
      .where(
        and(
          eq(s.authFactors.ownerId, owner.id),
          isNotNull(s.authFactors.verifiedAt),
          ne(s.authFactors.name, FACTOR_NAME),
        ),
      );
    if (!phones.length)
      fail("No phone authenticator found. Sign in to the app once to set one up.");
    const code = await ask("  6-digit code from your phone's authenticator app: ");
    const phone = phones.find(
      (f) =>
        matchCode(decrypt(f.secretCipher, keys, `${f.id}:totp`), code, {
          lastUsedStep: f.lastUsedStep,
        }) !== null,
    );
    if (!phone) fail("That code did not work. Run this again with the next code.");

    // The old "e2e" authenticator's key is only in .env.test.local, so replace it.
    await db
      .delete(s.authFactors)
      .where(and(eq(s.authFactors.ownerId, owner.id), eq(s.authFactors.name, FACTOR_NAME)));

    const existing = existsSync(ENV_FILE) ? readFileSync(ENV_FILE, "utf8") : "";
    if (removing) {
      writeFileSync(ENV_FILE, upsertEnv(existing, { E2E_PASSWORD: "", E2E_TOTP_SECRET: "" }));
      console.log(
        "  Done. The e2e authenticator is gone and .env.test.local no longer has the password.\n",
      );
      return;
    }

    const id = crypto.randomUUID();
    const secret = newTotpSecret();
    await db.insert(s.authFactors).values({
      id,
      ownerId: owner.id,
      name: FACTOR_NAME,
      secretCipher: encrypt(secret, keys[0]!, `${id}:totp`),
      verifiedAt: new Date(),
      createdAt: new Date(),
    });
    writeFileSync(
      ENV_FILE,
      upsertEnv(existing, { E2E_PASSWORD: envQuote(password), E2E_TOTP_SECRET: secret }),
    );
    console.log(
      "  Done. The tests can now sign in. When you sign in yourself, the 2FA page lets you\n" +
        "  pick an authenticator: keep your phone's one selected.\n",
    );
  } finally {
    await end();
  }
}

main().catch((err: unknown) => fail(err instanceof Error ? err.message : String(err)));
