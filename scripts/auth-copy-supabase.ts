/**
 * One-time move (MySQL plan, step M2): copies your password and authenticators from Supabase
 * Auth, so you sign in as before: same password, same 6-digit codes, nothing to scan.
 *
 *   pnpm auth:copy-supabase --dry-run   Copies and checks everything, then rolls back.
 *   pnpm auth:copy-supabase             Copies for real.
 *
 * Reads SUPABASE_DATABASE_URL and changes nothing there. The password stays a bcrypt hash; each
 * authenticator key is encrypted with VAULT_KEY. No password, hash or key is ever printed.
 * Run again safely: what's already copied is left alone (--replace overwrites the password).
 */
import { and, eq } from "drizzle-orm";
import postgres from "postgres";
import { base32Decode } from "../src/lib/auth/totp";
import { decrypt, encrypt } from "../src/lib/vault-crypto";
import { connect, requireEnv, schema as s, vaultKeysFromEnv } from "./lib";

class DryRun extends Error {}

type SourceFactor = { id: string; name: string | null; secret: string; created_at: Date };

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const replace = process.argv.includes("--replace");
  const email = requireEnv("ALLOWED_EMAIL").trim().toLowerCase();
  const keys = vaultKeysFromEnv();

  const pg = postgres(requireEnv("SUPABASE_DATABASE_URL"), { prepare: false, max: 1 });
  let source: { id: string; hash: string | null; factors: SourceFactor[] };
  try {
    const [user] = await pg<{ id: string; hash: string | null }[]>`
      select id, encrypted_password as hash from auth.users where lower(email) = ${email}`;
    if (!user) throw new Error("Supabase has no user with ALLOWED_EMAIL.");
    const factors = await pg<SourceFactor[]>`
      select id, friendly_name as name, secret, created_at from auth.mfa_factors
      where user_id = ${user.id} and factor_type = 'totp' and status = 'verified'
      order by created_at`;
    source = { ...user, factors };
  } finally {
    await pg.end({ timeout: 5 });
  }

  const { db, end } = connect();
  try {
    const [owner] = await db.select().from(s.users).where(eq(s.users.email, email));
    if (!owner)
      throw new Error("No user in MySQL for ALLOWED_EMAIL. Run pnpm db:copy-supabase first.");
    if (owner.id !== source.id)
      throw new Error("The MySQL user and the Supabase user have different ids.");
    const lines: string[] = [];

    try {
      await db.transaction(async (tx) => {
        // Password: Supabase stores bcrypt, which is what the app checks.
        if (!source.hash || !/^\$2[aby]\$\d\d\$.{53}$/.test(source.hash)) {
          lines.push("! Supabase has no bcrypt password for you: set one with pnpm owner:create");
        } else if (owner.passwordHash && !replace) {
          lines.push("- Password already set here (left alone; --replace overwrites it)");
        } else {
          await tx
            .update(s.users)
            .set({ passwordHash: source.hash, passwordChangedAt: new Date() })
            .where(eq(s.users.id, owner.id));
          lines.push("✓ Password copied (your current password keeps working)");
        }

        for (const f of source.factors) {
          const name = (f.name || "Authenticator").slice(0, 60);
          try {
            if (base32Decode(f.secret).length < 10) throw new Error("short");
          } catch {
            lines.push(`! "${name}": its key isn't a valid authenticator key, skipped`);
            continue;
          }
          const [same] = await tx.select().from(s.authFactors).where(eq(s.authFactors.id, f.id));
          if (same) {
            lines.push(`- Authenticator "${name}" already copied`);
            continue;
          }
          const [clash] = await tx
            .select()
            .from(s.authFactors)
            .where(and(eq(s.authFactors.ownerId, owner.id), eq(s.authFactors.name, name)));
          if (clash) {
            lines.push(`! An authenticator named "${name}" already exists here, skipped`);
            continue;
          }
          const aad = `${f.id}:totp`;
          await tx.insert(s.authFactors).values({
            id: f.id,
            ownerId: owner.id,
            name,
            secretCipher: encrypt(f.secret, keys[0]!, aad),
            verifiedAt: f.created_at,
            createdAt: f.created_at,
          });
          // Read it back and check it decrypts to the same key (compared here, never shown).
          const [stored] = await tx.select().from(s.authFactors).where(eq(s.authFactors.id, f.id));
          if (!stored || decrypt(stored.secretCipher, keys, aad) !== f.secret) {
            throw new Error(`"${name}" didn't read back the same. Nothing was changed.`);
          }
          lines.push(`✓ Authenticator "${name}" copied (same codes as before)`);
        }

        const [after] = await tx.select().from(s.users).where(eq(s.users.id, owner.id));
        if (
          source.hash &&
          after?.passwordHash !== source.hash &&
          (replace || !owner.passwordHash)
        ) {
          throw new Error("The password didn't read back the same. Nothing was changed.");
        }
        if (dryRun) throw new DryRun();
      });
    } catch (err) {
      if (!(err instanceof DryRun)) throw err;
    }
    for (const line of lines) console.log(`  ${line}`);
    console.log(dryRun ? "✓ Dry run: everything checked, nothing was changed." : "✓ Done.");
  } finally {
    await end();
  }
}

main().catch((err: unknown) => {
  console.error(`✗ ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
