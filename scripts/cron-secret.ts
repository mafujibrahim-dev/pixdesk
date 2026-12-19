/**
 * pnpm cron:init  Adds a random CRON_SECRET to .env.local if there isn't one. Never prints it.
 * With it set, POST /api/cron (Authorization: Bearer <CRON_SECRET>) runs the background jobs:
 * for hosts that put an idle app to sleep, call it from a cron job or n8n every few minutes.
 */
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { upsertEnv } from "./env-file";

const ENV_PATH = resolve(process.cwd(), ".env.local");
const text = existsSync(ENV_PATH) ? readFileSync(ENV_PATH, "utf8") : "";
if (/^CRON_SECRET=.+/m.test(text)) {
  console.log("✓ CRON_SECRET is already set in .env.local (left unchanged).");
} else {
  writeFileSync(
    ENV_PATH,
    upsertEnv(text, { CRON_SECRET: randomBytes(32).toString("base64url") }),
    "utf8",
  );
  console.log(
    "✓ Added CRON_SECRET to .env.local. Copy it to your host's variables when you deploy.",
  );
}
