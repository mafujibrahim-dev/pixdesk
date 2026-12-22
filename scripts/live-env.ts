/**
 * pnpm live:env [https://address]
 *
 * Makes live/pixdesk-starter.zip (git-ignored): the folder `pixdesk` for the server, with the
 * startup file, the deploy script and settings.env. Upload it once and extract it in the home
 * folder. Prints only the names of the settings, never a value. A copy of the settings stays in
 * live/settings.env so making it again keeps the same CRON_SECRET; delete both when it works.
 *
 * The database is the one in DATABASE_URL, reached as "localhost" from the server. VAULT_KEY is the
 * same as here: the vault and your authenticators are encrypted with it. CRON_SECRET is new, and
 * kept if the file is made again.
 */
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { config, parse } from "dotenv";
import { zipSync, type Zippable } from "fflate";

const env = config({ path: ".env.local", quiet: true }).parsed ?? {};
const address = new URL(process.argv[2] ?? "https://crm.pixgads.com");
const file = resolve("live", "settings.env");

function need(name: string) {
  const value = env[name];
  if (!value) throw new Error(`${name} is missing in .env.local`);
  return value;
}

try {
  if (address.protocol !== "https:") throw new Error("The live address has to start with https://");
  const db = new URL(need("DATABASE_URL"));
  if (db.protocol !== "mysql:") throw new Error("DATABASE_URL isn't a MySQL address");
  db.hostname = "localhost";
  const before = existsSync(file) ? parse(readFileSync(file)) : {};
  const out: Record<string, string | undefined> = {
    DATABASE_URL: db.toString(),
    ALLOWED_EMAIL: need("ALLOWED_EMAIL"),
    NEXT_PUBLIC_APP_URL: address.origin,
    VAULT_KEY: need("VAULT_KEY"),
    VAULT_KEY_VERSION: env.VAULT_KEY_VERSION || "1",
    VAULT_KEY_OLD: env.VAULT_KEY_OLD || undefined,
    VAULT_KEY_OLD_VERSION: env.VAULT_KEY_OLD_VERSION || undefined,
    CRON_SECRET: before.CRON_SECRET || randomBytes(32).toString("base64url"),
    // The bot is linked when the site goes live (M6).
    TELEGRAM_MODE: "off",
  };
  const lines = Object.entries(out).filter((e): e is [string, string] => Boolean(e[1]));
  if (lines.some(([, v]) => /[\r\n]/.test(v))) throw new Error("A value has a line break in it");
  mkdirSync("live", { recursive: true });
  const settings = lines.map(([k, v]) => `${k}=${v}\n`).join("");
  writeFileSync(file, settings, { mode: 0o600 });

  // Unix permissions go along in the zip: only your cPanel user can read any of it.
  const entry = (data: Uint8Array): Zippable[string] => [data, { os: 3, attrs: 0o100600 << 16 }];
  const folder: Zippable[string] = [new Uint8Array(), { os: 3, attrs: 0o040700 << 16 }];
  const script = (name: string) =>
    entry(Buffer.from(readFileSync(resolve("deploy/server", name), "utf8").replace(/\r\n/g, "\n")));
  writeFileSync(
    resolve("live", "pixdesk-starter.zip"),
    zipSync({
      "pixdesk/": folder,
      "pixdesk/app.js": script("app.js"),
      "pixdesk/deploy.sh": script("deploy.sh"),
      "pixdesk/settings.env": entry(Buffer.from(settings)),
      "pixdesk/incoming/": folder,
      "pixdesk/tmp/": folder,
    }),
    { mode: 0o600 },
  );
  console.log("✓ Made live/pixdesk-starter.zip: app.js, deploy.sh, settings.env");
  console.log(`  Settings: ${lines.map(([k]) => k).join(", ")}`);
  console.log(
    `  Database: ${db.pathname.slice(1)} on the server itself. Address: ${address.origin}`,
  );
  console.log("  It holds your keys: upload it only to your own cPanel (docs/deploy.md).");
} catch (err) {
  console.error(`✗ ${(err as Error).message}`);
  process.exit(1);
}
