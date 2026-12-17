import { expect, type Page } from "@playwright/test";
import { authenticator } from "otplib";

export const hasOwnerLogin = Boolean(process.env.E2E_PASSWORD && process.env.E2E_TOTP_SECRET);
export const NEEDS_LOGIN = "Run scripts/setup-e2e.cmd once to let the tests sign in";

/** Signs in with password + the tests' own "e2e" authenticator (see scripts/setup-e2e.ts). */
export async function signInAsOwner(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(process.env.ALLOWED_EMAIL!);
  await page.getByLabel("Password").fill(process.env.E2E_PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/login\/mfa$/);
  // The account also has your phone's authenticator: pick the one these tests own.
  const picker = page.getByLabel("Authenticator");
  await expect(picker).toBeVisible();
  await picker.selectOption({ label: "e2e" });
  await page.getByLabel("Code").fill(authenticator.generate(process.env.E2E_TOTP_SECRET!));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
}
