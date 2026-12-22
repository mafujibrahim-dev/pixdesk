import { expect, test } from "@playwright/test";
import { hasOwnerLogin, NEEDS_LOGIN, signInAsOwner } from "./helpers";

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
  // Next.js adds its own (empty) role="alert" route announcer, so match the message itself.
  await expect(
    page.getByRole("alert").filter({ hasText: "Email or password is incorrect." }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/login(\?|$)/);
});

test.describe("signed in as the owner", () => {
  test.skip(!hasOwnerLogin, NEEDS_LOGIN);

  test("every sidebar link opens its section", async ({ page, isMobile }) => {
    test.setTimeout(180_000);
    await signInAsOwner(page);
    for (const [label, path] of NAV) {
      const nav = page.getByRole("navigation", { name: "Main" });
      if (isMobile) {
        // A tap before the page's JavaScript has loaded does nothing (measured on a production
        // build: under 0.3 s on a slow phone, seconds on a dev server), so tap again, as you would.
        await expect(async () => {
          if (!(await nav.isVisible())) {
            await page.getByRole("button", { name: "Open menu" }).click({ timeout: 2_000 });
          }
          await expect(nav).toBeVisible({ timeout: 1_000 });
        }).toPass({ timeout: 20_000 });
      }
      await nav.getByRole("link", { name: label }).click();
      await expect(page).toHaveURL(new RegExp(`${path}$`), { timeout: 20_000 });
      if (isMobile) await expect(nav).toBeHidden(); // The menu closes itself.
      // My Day's heading is the greeting ("Good morning"), not the section name.
      const heading = page.getByRole("heading", { level: 1 });
      await expect(label === "My Day" ? heading : heading.filter({ hasText: label })).toBeVisible({
        timeout: 20_000,
      });
    }
  });
});
