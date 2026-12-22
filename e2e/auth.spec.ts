import { expect, test } from "@playwright/test";
import { freshCode, hasOwnerLogin, NEEDS_LOGIN, signInAsOwner } from "./helpers";

/*
 * The app's own sign-in (MySQL plan, M2): codes are checked by the app, and a signed-out
 * session is dead in the database, not just deleted from this browser.
 */
test.describe("own sign-in", () => {
  test.skip(!hasOwnerLogin, NEEDS_LOGIN);
  test.skip(({ isMobile }) => isMobile, "Runs once, on desktop");

  test("a wrong code is refused, then the right one signs in", async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto("/login");
    await page.getByLabel("Email").fill(process.env.ALLOWED_EMAIL!);
    await page.getByLabel("Password").fill(process.env.E2E_PASSWORD!);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/login\/mfa$/, { timeout: 30_000 });
    await page.getByLabel("Authenticator").selectOption({ label: "e2e" });

    const right = await freshCode(process.env.E2E_TOTP_SECRET!);
    const wrong = right === "000000" ? "111111" : "000000";
    await page.getByLabel("Code").fill(wrong);
    await page.getByRole("button", { name: "Verify" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "That code did not work" })).toBeVisible(
      { timeout: 30_000 },
    );
    // Back on the code page (the error comes back in the address), same authenticator chosen.
    await expect(page).toHaveURL(/\/login\/mfa\?/);
    await expect(page.getByLabel("Authenticator")).toHaveValue(/.+/);
    expect(await page.getByLabel("Authenticator").locator("option:checked").textContent()).toBe(
      "e2e",
    );

    await page.getByLabel("Code").fill(right);
    await page.getByRole("button", { name: "Verify" }).click();
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
  });

  test("signing out ends the session, even for a copy of its cookie", async ({
    page,
    browser,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    await signInAsOwner(page, { fresh: true }); // Its own session: this test ends it.
    const cookie = (await page.context().cookies()).find((c) => c.name === "pixdesk_session");
    expect(cookie, "session cookie").toBeTruthy();
    expect(cookie!.httpOnly).toBe(true);
    expect(cookie!.sameSite).toBe("Lax");

    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login$/, { timeout: 30_000 });

    // The same cookie in another browser gets nowhere: the session is gone from the database.
    const other = await browser.newContext({ baseURL });
    try {
      await other.addCookies([cookie!]);
      const replay = await other.newPage();
      await replay.goto("/dashboard");
      await expect(replay).toHaveURL(/\/login$/, { timeout: 30_000 });
    } finally {
      await other.close();
    }
  });
});
