import { defineConfig, devices } from "@playwright/test";
import { resolve } from "node:path";
import { config } from "dotenv";

config({ path: ".env.local" });
config({ path: ".env.test.local", override: true });

const PORT = 3100;
/**
 * E2E_BUILD=1 (pnpm test:e2e:build) tests a production build, as the live site runs it: faster,
 * because pages don't compile on first visit. The default is the dev server, which explains
 * browser errors in full and allows the webhook test's receiver on this machine.
 */
const BUILT = process.env.E2E_BUILD === "1";

export default defineConfig({
  testDir: "./e2e",
  // Signs the test browsers' sessions out after the run (e2e/global-teardown.ts).
  globalTeardown: "./e2e/global-teardown.ts",
  fullyParallel: false,
  // One at a time: signed-in tests share one account and must not reuse a 2FA code.
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    // Traces record typed text, including the password, so they stay off.
    trace: "off",
    screenshot: "off",
    video: "off",
  },
  // " PixDeskE2E" marks the tests' sessions: Settings → Security shows them as "Automated tests",
  // and the teardown signs exactly those out.
  projects: [
    {
      name: "desktop",
      use: {
        ...devices["Desktop Chrome"],
        userAgent: `${devices["Desktop Chrome"].userAgent} PixDeskE2E`,
      },
    },
    {
      name: "mobile",
      use: { ...devices["Pixel 7"], userAgent: `${devices["Pixel 7"].userAgent} PixDeskE2E` },
    },
  ],
  webServer: {
    command: BUILT
      ? `pnpm exec next build && pnpm exec next start --port ${PORT}`
      : `pnpm dev --port ${PORT}`,
    url: `http://localhost:${PORT}/login`,
    reuseExistingServer: !process.env.CI,
    timeout: BUILT ? 400_000 : 120_000,
    // The test server must not poll Telegram alongside your dev server (Telegram allows one).
    env: {
      NEXT_DIST_DIR: BUILT ? ".next-build" : ".next-e2e",
      TELEGRAM_MODE: "off",
      // A built app takes no backups without a folder of its own; the dev server's default is this.
      BACKUP_DIR: process.env.BACKUP_DIR ?? resolve("backups/app"),
    },
  },
});
