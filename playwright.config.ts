import { defineConfig, devices } from "@playwright/test";
import { config } from "dotenv";

config({ path: ".env.local" });
config({ path: ".env.test.local", override: true });

const PORT = 3100;

export default defineConfig({
  testDir: "./e2e",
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
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: `pnpm dev --port ${PORT}`,
    url: `http://localhost:${PORT}/login`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    // The test server must not poll Telegram alongside your dev server (Telegram allows one).
    env: { NEXT_DIST_DIR: ".next-e2e", TELEGRAM_MODE: "off" },
  },
});
