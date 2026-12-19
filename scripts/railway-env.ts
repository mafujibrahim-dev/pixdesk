/**
 * pnpm deploy:env https://<your live address>
 * Writes railway.env (git-ignored): the variables the live server needs, taken from .env.local,
 * ready to paste into Railway → Variables → Raw Editor. Prints only the variable names, never a
 * value. Delete the file once pasted.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "dotenv";

const REQUIRED = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "DATABASE_URL",
  "ALLOWED_EMAIL",
  "VAULT_KEY",
  "VAULT_KEY_VERSION",
] as const;
const OPTIONAL = ["VAULT_KEY_OLD", "VAULT_KEY_OLD_VERSION", "CRON_SECRET"] as const;

function main() {
  const url = (process.argv[2] ?? "").trim().replace(/\/$/, "");
  if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(url)) {
    throw new Error(
      "Give the live address, e.g. pnpm deploy:env https://pixdesk-production.up.railway.app",
    );
  }
  const path = resolve(process.cwd(), ".env.local");
  if (!existsSync(path)) throw new Error(".env.local not found");
  const env = parse(readFileSync(path, "utf8"));
  const missing = REQUIRED.filter((k) => !env[k]);
  if (missing.length) throw new Error(`.env.local is missing ${missing.join(", ")}`);

  const out: Record<string, string> = {};
  for (const k of REQUIRED) out[k] = env[k]!;
  out.NEXT_PUBLIC_APP_URL = url;
  // The port Railway's domain points at (choose 3000 when it asks).
  out.PORT = "3000";
  for (const k of OPTIONAL) if (env[k]) out[k] = env[k]!;
  // The live server receives Telegram through a webhook (your PC then stops polling).
  if (env.TELEGRAM_BOT_TOKEN) {
    out.TELEGRAM_BOT_TOKEN = env.TELEGRAM_BOT_TOKEN;
    if (env.TELEGRAM_WEBHOOK_SECRET) out.TELEGRAM_WEBHOOK_SECRET = env.TELEGRAM_WEBHOOK_SECRET;
    out.TELEGRAM_MODE = "webhook";
  }
  const quote = (v: string) => (/^[\w@.:/+=-]*$/.test(v) ? v : JSON.stringify(v));
  writeFileSync(
    resolve(process.cwd(), "railway.env"),
    Object.entries(out)
      .map(([k, v]) => `${k}=${quote(v)}`)
      .join("\n") + "\n",
    "utf8",
  );
  console.log("✓ Wrote railway.env with:", Object.keys(out).join(", "));
  console.log(
    "  Paste its contents into Railway → your service → Variables → Raw Editor, then delete it.",
  );
}

try {
  main();
} catch (err) {
  console.error(`✗ ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
