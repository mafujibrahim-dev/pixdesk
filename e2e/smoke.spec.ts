import { expect, test, type Page } from "@playwright/test";
import { authenticator } from "otplib";

const NAV = [
  ["Dashboard", "/dashboard"],
  ["My Day", "/my-day"],
  ["Clients", "/clients"],
  ["Projects", "/projects"],
  ["Calendar", "/calendar"],
  ["Invoices", "/invoices"],
  ["Payments", "/payments"],
  ["Expenses", "/expenses"],
  ["Analytics", "/analytics"],
  ["Settings", "/settings"],
] as const;

test("signed-out visitors are sent to the login page", async ({ page }) => {
  await page.goto("/clients");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByText("Sign in to PixDesk")).toBeVisible();
});

test("an email that is not on the allowlist cannot sign in", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill("intruder@example.com");
  await page.getByLabel("Password").fill("not-the-password-123");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert")).toHaveText("Email or password is incorrect.");
  await expect(page).toHaveURL(/\/login$/);
});

async function signInAsOwner(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(process.env.ALLOWED_EMAIL!);
  await page.getByLabel("Password").fill(process.env.E2E_PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/login\/mfa$/);
  await page.getByLabel("Code").fill(authenticator.generate(process.env.E2E_TOTP_SECRET!));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

test.describe("signed in as the owner", () => {
  test.skip(
    !process.env.E2E_PASSWORD || !process.env.E2E_TOTP_SECRET,
    "Set E2E_PASSWORD and E2E_TOTP_SECRET in .env.test.local to run",
  );

  test("every sidebar link opens its section", async ({ page, isMobile }) => {
    await signInAsOwner(page);
    for (const [label, path] of NAV) {
      if (isMobile) await page.getByRole("button", { name: "Open menu" }).click();
      await page
        .getByRole("navigation", { name: "Main" })
        .getByRole("link", { name: label })
        .click();
      await expect(page).toHaveURL(new RegExp(`${path}$`));
      await expect(page.getByRole("heading", { level: 1, name: label })).toBeVisible();
    }
  });
});
