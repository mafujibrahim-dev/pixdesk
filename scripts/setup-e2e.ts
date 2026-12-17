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
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { authenticator } from "otplib";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { upsertEnv } from "./env-file";
import { requireEnv } from "./lib";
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

/** Signs in with password + a phone code, so the session can change authenticators (aal2). */
async function signInFully(supabase: SupabaseClient, email: string) {
  const password = await askHidden("  Your PixDesk password: ");
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) fail("Email or password is incorrect. Nothing was changed.");

  const { data: factors, error: listError } = await supabase.auth.mfa.listFactors();
  if (listError) fail(`Could not read your authenticators: ${listError.message}`);
  const phone = factors.totp.find(
    (f) => f.status === "verified" && f.friendly_name !== FACTOR_NAME,
  );
  if (!phone) fail("No phone authenticator found. Sign in to the app once to set one up.");

  const code = await ask("  6-digit code from your phone's authenticator app: ");
  const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({
    factorId: phone.id,
    code: code.replace(/\s/g, ""),
  });
  if (verifyError) fail("That code did not work. Run this again with the next code.");
  return { password, factors: factors.all };
}

async function main() {
  const email = requireEnv("ALLOWED_EMAIL");
  const supabase = createClient(
    requireEnv("NEXT_PUBLIC_SUPABASE_URL"),
    requireEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
    { auth: { persistSession: false, autoRefreshToken: false } },
  );

  console.log(
    removing
      ? '\n  This removes the "e2e" authenticator from your account.\n'
      : "\n  This lets the automated tests sign in as you.\n" +
          "  Your password and a test authenticator key are saved in .env.test.local\n" +
          "  on this PC only (never committed). Remove them later with remove-e2e.cmd.\n",
  );

  const { password, factors } = await signInFully(supabase, email);

  // Old "e2e" authenticators can't be reused (their key isn't stored anywhere), so replace them.
  for (const f of factors.filter((x) => x.friendly_name === FACTOR_NAME)) {
    const { error } = await supabase.auth.mfa.unenroll({ factorId: f.id });
    if (error) fail(`Could not remove the old e2e authenticator: ${error.message}`);
  }

  const existing = existsSync(ENV_FILE) ? readFileSync(ENV_FILE, "utf8") : "";

  if (removing) {
    writeFileSync(ENV_FILE, upsertEnv(existing, { E2E_PASSWORD: "", E2E_TOTP_SECRET: "" }));
    await supabase.auth.signOut();
    console.log(
      "  Done. The e2e authenticator is gone and .env.test.local no longer has the password.\n",
    );
    return;
  }

  const { data: enrolled, error: enrollError } = await supabase.auth.mfa.enroll({
    factorType: "totp",
    friendlyName: FACTOR_NAME,
  });
  if (enrollError) fail(`Could not add the e2e authenticator: ${enrollError.message}`);
  const secret = enrolled.totp.secret;
  const { error: confirmError } = await supabase.auth.mfa.challengeAndVerify({
    factorId: enrolled.id,
    code: authenticator.generate(secret),
  });
  if (confirmError) fail(`Could not confirm the e2e authenticator: ${confirmError.message}`);

  writeFileSync(
    ENV_FILE,
    upsertEnv(existing, { E2E_PASSWORD: envQuote(password), E2E_TOTP_SECRET: secret }),
  );
  await supabase.auth.signOut();
  console.log(
    "  Done. The tests can now sign in. When you sign in yourself, the 2FA page lets you\n" +
      "  pick an authenticator: keep your phone's one selected.\n",
  );
}

main().catch((err: unknown) => fail(err instanceof Error ? err.message : String(err)));
