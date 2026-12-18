import { expect, type Page } from "@playwright/test";
import { authenticator } from "otplib";

export const hasOwnerLogin = Boolean(process.env.E2E_PASSWORD && process.env.E2E_TOTP_SECRET);
export const NEEDS_LOGIN = "Run scripts/setup-e2e.cmd once to let the tests sign in";

let lastCode = "";

/** A fresh code: Supabase rejects a code that was already used, so wait for the next one. */
export async function freshCode(secret: string): Promise<string> {
  let code = authenticator.generate(secret);
  if (code === lastCode) {
    await new Promise((r) => setTimeout(r, (authenticator.timeRemaining() + 1) * 1000));
    code = authenticator.generate(secret);
  }
  lastCode = code;
  return code;
}

/** Signs in with password + the tests' own "e2e" authenticator (see scripts/setup-e2e.ts). */
export async function signInAsOwner(page: Page) {
  try {
    await page.goto("/login");
    await page.getByLabel("Email").fill(process.env.ALLOWED_EMAIL!);
    await page.getByLabel("Password").fill(process.env.E2E_PASSWORD!);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/login\/mfa$/, { timeout: 30_000 });
    // The account also has your phone's authenticator: pick the one these tests own.
    const picker = page.getByLabel("Authenticator");
    await expect(picker).toBeVisible();
    await picker.selectOption({ label: "e2e" });
    await page.getByLabel("Code").fill(await freshCode(process.env.E2E_TOTP_SECRET!));
    await page.getByRole("button", { name: "Verify" }).click();
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
  } catch (err) {
    // A failure snapshot is taken after this; make sure it can't contain the password.
    await page
      .getByLabel("Password")
      .fill("")
      .catch(() => {});
    throw err;
  }
}
