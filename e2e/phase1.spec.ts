import { expect, test, type Locator, type Page } from "@playwright/test";
import { hasOwnerLogin, NEEDS_LOGIN, signInAsOwner } from "./helpers";

/*
 * Phase 1 acceptance, end to end, against the real database. The test makes its own
 * uniquely named client and task and deletes them for good at the end (via Trash).
 */

const SLOW = { timeout: 30_000 }; // server actions take a few seconds against the cloud DB

test.describe("Phase 1 acceptance", () => {
  test.skip(!hasOwnerLogin, NEEDS_LOGIN);
  test.skip(({ isMobile }) => isMobile, "Runs once, on desktop");

  test("phone check, duplicates, search and due-today reminder", async ({ page }) => {
    test.setTimeout(300_000);
    const stamp = Date.now().toString(36);
    const name = `E2E Zephyr ${stamp}`;
    const company = `Zephyrwind Labs ${stamp}`;
    const taskTitle = `E2E due today ${stamp}`;

    await signInAsOwner(page);

    try {
      // 3. A phone number from another country than the client's shows a warning.
      await page.goto("/clients?new=1");
      const form = page.getByRole("dialog");
      await form.getByLabel("Name", { exact: true }).fill(name);
      await form.getByLabel("Company").fill(company);
      await form.getByLabel("Country", { exact: true }).selectOption("US");
      await form.getByLabel("Phone", { exact: true }).fill("+44 20 7946 0958");
      await expect(
        form.getByText(/is a .+ number, but the client is in United States/),
      ).toBeVisible();
      await form.getByLabel("Phone", { exact: true }).fill("");
      await form.getByRole("button", { name: "Save" }).click();
      await expect(page).toHaveURL(/\/clients\/[0-9a-f-]{36}$/, SLOW);

      // 4. A second client with the same company is flagged as a possible duplicate.
      await page.goto("/clients?new=1");
      await form.getByLabel("Name", { exact: true }).fill(`E2E Other ${stamp}`);
      await form.getByLabel("Company").fill(company);
      await form.getByRole("button", { name: "Save" }).click();
      await expect(form.getByText("Possible duplicate")).toBeVisible(SLOW);
      await expect(form.getByText(name)).toBeVisible();
      await form.getByRole("button", { name: "Cancel" }).click();

      // 1. Search finds the client by a partial, lower-case name.
      await page.keyboard.press("Control+K");
      await page.getByPlaceholder(/Search clients/).fill(`zephyr ${stamp}`.slice(2));
      await expect(page.getByRole("option", { name: new RegExp(name) })).toBeVisible(SLOW);
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(/\/clients\/[0-9a-f-]{36}$/, SLOW);
      await expect(page.getByRole("heading", { level: 1 })).toContainText(name);

      // 2. A task due today shows up in notifications.
      await page.goto("/my-day");
      await page.getByLabel("Add a task for today…").fill(taskTitle);
      await page.keyboard.press("Enter");
      await expect(page.getByText("Task added")).toBeVisible(SLOW);
      await page.reload();
      await page.getByRole("button", { name: /^Notifications/ }).click();
      await expect(
        page.getByRole("menuitem").filter({ hasText: `Due today: ${taskTitle}` }),
      ).toBeVisible(SLOW);
      await page.keyboard.press("Escape");
    } finally {
      await cleanUp(page, { name, taskTitle });
    }
  });
});

/** Waits for a row: pages stream in slowly, so count() right after goto() can miss it. */
async function appears(locator: Locator): Promise<boolean> {
  return locator
    .first()
    .waitFor({ timeout: 20_000 })
    .then(() => true)
    .catch(() => false);
}

/** Deletes the test's client and task, then removes them from Trash for good. */
async function cleanUp(page: Page, { name, taskTitle }: { name: string; taskTitle: string }) {
  await page.goto("/my-day");
  const task = page.getByRole("listitem").filter({ hasText: taskTitle });
  if (await appears(task)) {
    await task.first().getByRole("button", { name: "More" }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
    await expect(page.getByText(/moved to Trash/)).toBeVisible(SLOW);
  }

  await page.goto("/clients?view=list");
  const link = page.getByRole("link", { name: new RegExp(name) });
  if (await appears(link)) {
    await link.first().click();
    await page.getByRole("button", { name: "Delete", exact: true }).first().click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
    await expect(page).toHaveURL(/\/clients$/, SLOW);
  }

  await page.goto("/settings/trash");
  for (const label of [taskTitle, name]) {
    const row = page.getByRole("listitem").filter({ hasText: label });
    if (!(await appears(row))) continue;
    await row.first().getByRole("button", { name: "Delete forever" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete forever" }).click();
    await expect(row).toHaveCount(0, SLOW);
  }
}
