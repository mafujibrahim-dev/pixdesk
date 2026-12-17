/**
 * Read-only health check of the database setup. Never prints connection strings.
 *
 *   pnpm db:check
 *
 * Tests both connection URLs, then reports tables, RLS, the sign-up guard and the owner.
 */
import { config } from "dotenv";
import postgres from "postgres";

config({ path: ".env.local", quiet: true });

async function check(key: "DATABASE_URL" | "DIRECT_DATABASE_URL") {
  const url = process.env[key];
  if (!url) return console.log(`✗ ${key} is not set`);
  const sql = postgres(url, { prepare: false, max: 1, connect_timeout: 15, onnotice: () => {} });
  try {
    await sql`select 1`;
    console.log(`✓ ${key} connects`);
    if (key !== "DIRECT_DATABASE_URL") return;

    const tables = await sql<{ name: string; rls: boolean; policies: number }[]>`
      select c.relname as name, c.relrowsecurity as rls,
             (select count(*)::int from pg_policies p
               where p.schemaname = 'public' and p.tablename = c.relname) as policies
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
      order by 1`;
    console.log(`  public tables: ${tables.length}`);
    for (const t of tables) {
      console.log(
        `    ${t.rls && t.policies > 0 ? "✓" : "✗"} ${t.name} (RLS ${t.rls ? "on" : "OFF"}, ${t.policies} policies)`,
      );
    }

    const [mig] = await sql`select to_regclass('drizzle.__drizzle_migrations') is not null as ok`;
    if (mig?.ok) {
      const [{ n } = { n: 0 }] =
        await sql`select count(*)::int as n from drizzle.__drizzle_migrations`;
      console.log(`  migrations applied: ${n}`);
    } else {
      console.log("  migrations applied: 0");
    }

    const [hook] =
      await sql`select to_regprocedure('public.hook_allowlist_signup(jsonb)') is not null as ok`;
    console.log(`  ${hook?.ok ? "✓" : "✗"} sign-up guard function`);

    const [cfg] = await sql`select to_regclass('private.app_config') is not null as ok`;
    if (cfg?.ok) {
      const [row] = await sql`select value from private.app_config where key = 'allowed_email'`;
      const allowed = process.env.ALLOWED_EMAIL?.trim().toLowerCase();
      console.log(
        `  ${row && row.value === allowed ? "✓" : "✗"} guard email ${row ? (row.value === allowed ? "matches ALLOWED_EMAIL" : "differs from ALLOWED_EMAIL") : "not set (run pnpm owner:create)"}`,
      );
    }

    const [anon] = await sql`
      select count(*)::int as n from information_schema.role_table_grants
      where grantee = 'anon' and table_schema = 'public'`;
    console.log(`  ${anon?.n === 0 ? "✓" : "✗"} anon role table grants: ${anon?.n}`);

    const [users] = await sql`select count(*)::int as n from auth.users`;
    console.log(`  auth users: ${users?.n}`);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.log(`✗ ${key} failed: ${msg.replaceAll(url, "<url>")}`);
    process.exitCode = 1;
  } finally {
    await sql.end({ timeout: 5 });
  }
}

async function main() {
  await check("DATABASE_URL");
  await check("DIRECT_DATABASE_URL");
}

void main();
