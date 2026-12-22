import { expect, type BrowserContext, type Page } from "@playwright/test";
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

type Cookies = Awaited<ReturnType<BrowserContext["cookies"]>>;
/** This run's signed-in cookies, in memory only. */
let signedIn: Cookies | null = null;

/**
 * Signed in, on the dashboard. The first call in a run signs in for real (password, then a code
 * from the tests' own "e2e" authenticator, see scripts/setup-e2e.ts); later ones reuse that
 * session in their own browser context, because each code works once and a new one takes up to
 * 30 seconds. `fresh` always signs in for real, with a session of its own.
 */
export async function signInAsOwner(page: Page, opts: { fresh?: boolean } = {}) {
  if (signedIn && !opts.fresh) {
    await page.context().addCookies(signedIn);
    await page.goto("/dashboard");
    if (new URL(page.url()).pathname === "/dashboard") return;
    await page.context().clearCookies();
  }
  await signInForReal(page);
  if (!opts.fresh) signedIn = await page.context().cookies();
}

async function signInForReal(page: Page) {
  try {
    await page.goto("/login");
    await page.getByLabel("Email").fill(process.env.ALLOWED_EMAIL!);
    await page.getByLabel("Password").fill(process.env.E2E_PASSWORD!);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/login\/mfa$/, { timeout: 30_000 });
    for (let attempt = 1; attempt <= 2; attempt++) {
      // The account also has your phone's authenticator: pick the one these tests own.
      const picker = page.getByLabel("Authenticator");
      await expect(picker).toBeVisible();
      await picker.selectOption({ label: "e2e" });
      await page.getByLabel("Code").fill(await freshCode(process.env.E2E_TOTP_SECRET!));
      const answered = page.waitForResponse(
        (r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/auth/code",
      );
      await page.getByRole("button", { name: "Verify" }).click();
      const to = (await answered).headers()["location"] ?? "";
      // Refused: another run may have used this code moments ago. Try the next one, once.
      if (to.includes("e=code") && attempt === 1) {
        await expect(page).toHaveURL(/e=code/);
        continue;
      }
      break;
    }
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
  } catch (err) {
    // A failure snapshot is taken after this; make sure it can't contain the password.
    const password = page.getByLabel("Password");
    if (await password.isVisible().catch(() => false)) {
      await password.fill("", { timeout: 2_000 }).catch(() => {});
    }
    throw err;
  }
}
