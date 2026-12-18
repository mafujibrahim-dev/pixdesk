import { expect, test, type Locator, type Page } from "@playwright/test";
import { freshCode, hasOwnerLogin, NEEDS_LOGIN, signInAsOwner } from "./helpers";

/*
 * Phase 3 acceptance, end to end, against the real database: a project from a template, a
 * timer started and stopped on it, the calendar showing its tasks, a vault secret saved and
 * revealed with a 2FA code, and the CSV export. The test makes its own client and deletes it
 * for good at the end, with everything attached to it.
 */

const SLOW = { timeout: 30_000 };

test.describe("Phase 3 acceptance", () => {
  test.skip(!hasOwnerLogin, NEEDS_LOGIN);
  test.skip(({ isMobile }) => isMobile, "Runs once, on desktop");

  test("template → timer → calendar → vault reveal → CSV export", async ({ page }) => {
    test.setTimeout(360_000);
    const stamp = Date.now().toString(36);
    const name = `E2E Ops ${stamp}`;
    const title = `E2E project ${stamp}`;
    // Made up for this test; it only ever exists encrypted, and is deleted at the end.
    const secret = `e2e-secret-${stamp}`;

    await signInAsOwner(page);
    try {
      // A client of our own.
      await page.goto("/clients?new=1");
      const clientForm = page.getByRole("dialog");
      await clientForm.getByLabel("Name", { exact: true }).fill(name);
      await clientForm.getByRole("button", { name: "Save" }).click();
      await expect(page).toHaveURL(/\/clients\/[0-9a-f-]{36}$/, SLOW);
      const clientUrl = page.url();

      // A project from the "GTM + GA4 setup" template, starting today.
      await page.goto("/projects?new=1");
      const form = page.getByRole("dialog");
      const template = form.getByLabel("From template");
      await expect(template).toBeEnabled(SLOW);
      await template.selectOption({ label: "GTM + GA4 setup" });
      await expect(form.getByText(/Adds \d+ tasks/)).toBeVisible();
      await form.getByLabel("Title").fill(title);
      const client = form.getByLabel("Client", { exact: true });
      const option = client.locator("option", { hasText: name });
      await client.selectOption((await option.getAttribute("value"))!);
      await form.getByRole("button", { name: "Save" }).click();
      await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/, SLOW);
      await expect(page.getByRole("tab", { name: /Tasks\s*6/ })).toBeVisible(SLOW);

      // Start a timer on it from the header, then stop it.
      await page.getByRole("button", { name: "Start timer" }).first().click();
      const timer = page.getByRole("dialog");
      const project = timer.getByLabel("Project");
      await expect(project).toBeEnabled(SLOW);
      await project.selectOption({ label: `${title} · ${name}` });
      await timer.getByRole("button", { name: "Start timer" }).click();
      const running = page.getByRole("button", { name: /Timer running/ });
      await expect(running).toBeVisible(SLOW);
      await running.click();
      await page.getByRole("menuitem", { name: "Stop", exact: true }).click();
      await expect(page.getByText(/Stopped: .* logged/)).toBeVisible(SLOW);

      // The calendar lists the template's tasks under the project.
      await page.goto("/calendar?view=agenda");
      await expect(page.getByText(title).first()).toBeVisible(SLOW);

      // Vault: save a secret, then reveal it with a code from the tests' own authenticator.
      await page.goto(clientUrl);
      await page.getByRole("tab", { name: /Access/ }).click();
      await page.getByRole("button", { name: "Add access" }).first().click();
      const vault = page.getByRole("dialog");
      await vault.getByLabel("Platform").selectOption("stape");
      await vault.getByLabel("Secret name").fill("API key");
      await vault.getByLabel("Secret", { exact: true }).fill(secret);
      await vault.getByRole("button", { name: "Save" }).click();
      await expect(page.getByText("Access saved")).toBeVisible(SLOW);
      await expect(page.getByText(secret)).toHaveCount(0);
      await page.getByRole("button", { name: "Reveal" }).click();
      const unlock = page.getByRole("dialog", { name: "Unlock the vault" });
      await unlock.getByLabel("2FA code").fill(await freshCode(process.env.E2E_TOTP_SECRET!));
      await unlock.getByRole("button", { name: "Unlock" }).click();
      await expect(page.getByText(secret)).toBeVisible(SLOW);
      await expect(page.getByText(/Vault unlocked until/)).toBeVisible();
      await page.getByRole("button", { name: "Hide" }).click();
      await expect(page.getByText(secret)).toHaveCount(0);

      // CSV export downloads a ZIP.
      await page.goto("/settings/data");
      const [zip] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("link", { name: "Download CSVs (ZIP)" }).click(),
      ]);
      expect(zip.suggestedFilename()).toMatch(/^pixdesk-export-\d{4}-\d{2}-\d{2}\.zip$/);
    } finally {
      await cleanUp(page, name);
    }
  });
});

async function appears(locator: Locator) {
  return locator
    .first()
    .waitFor({ state: "visible", timeout: 10_000 })
    .then(() => true)
    .catch(() => false);
}

/** Deletes the client (its project, tasks, time and vault entry go with it), then for good. */
async function cleanUp(page: Page, name: string) {
  await page.goto("/clients?view=list");
  const link = page.getByRole("link", { name: new RegExp(name) });
  if (await appears(link)) {
    await link.first().click();
    await page.getByRole("button", { name: "Delete", exact: true }).first().click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
    await expect(page).toHaveURL(/\/clients$/, SLOW);
  }
  await page.goto("/settings/trash");
  const row = page.getByRole("listitem").filter({ hasText: name });
  if (await appears(row)) {
    await row.first().getByRole("button", { name: "Delete forever" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete forever" }).click();
    await expect(row).toHaveCount(0, SLOW);
  }
}
