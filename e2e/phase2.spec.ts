import { expect, test, type Locator, type Page } from "@playwright/test";
import { hasOwnerLogin, NEEDS_LOGIN, signInAsOwner } from "./helpers";

/*
 * Phase 2 acceptance, end to end, against the real database: invoice a client, download the PDF,
 * log the payment from the invoice page, and see it paid on the invoice and the client page.
 * The test makes its own client and deletes it for good at the end (with its invoice and
 * payment). Deleting the newest invoice for good gives its number back, so your numbering keeps
 * no gap.
 */

const SLOW = { timeout: 30_000 };

test.describe("Phase 2 acceptance", () => {
  test.skip(!hasOwnerLogin, NEEDS_LOGIN);
  test.skip(({ isMobile }) => isMobile, "Runs once, on desktop");

  test("invoice → PDF → payment from the invoice page → paid", async ({ page }) => {
    test.setTimeout(300_000);
    const stamp = Date.now().toString(36);
    const name = `E2E Money ${stamp}`;

    await signInAsOwner(page);
    try {
      // A client of our own.
      await page.goto("/clients?new=1");
      const form = page.getByRole("dialog");
      await form.getByLabel("Name", { exact: true }).fill(name);
      await form.getByRole("button", { name: "Save" }).click();
      await expect(page).toHaveURL(/\/clients\/[0-9a-f-]{36}$/, SLOW);

      // New invoice from the client page's Money panel: $400 + 2 × $50 = $500.
      await page.getByRole("link", { name: "New invoice" }).click();
      await expect(page).toHaveURL(/\/invoices\/new\?client=/, SLOW);
      await page.getByLabel("Currency", { exact: true }).selectOption("USD");
      await page.getByLabel("Description 1").fill("Tracking audit");
      await page.getByLabel("Qty 1").fill("1");
      await page.getByLabel("Unit price 1").fill("400");
      await page.getByRole("button", { name: "Add line" }).click();
      await page.getByLabel("Description 2").fill("Extra hours");
      await page.getByLabel("Qty 2").fill("2");
      await page.getByLabel("Unit price 2").fill("50");
      await expect(page.getByText("$500.00").first()).toBeVisible();
      await page.getByRole("button", { name: "Save" }).click();
      await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}$/, SLOW);
      const invoiceUrl = page.url();

      // Mark sent, then download the PDF.
      await page.getByRole("button", { name: "Mark sent" }).click();
      await expect(page.getByText("Marked as sent")).toBeVisible(SLOW);
      const [pdf] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("link", { name: "Download PDF" }).click(),
      ]);
      expect(pdf.suggestedFilename()).toMatch(/^[A-Z]+-\d{4}-\d{3,}\.pdf$/);

      // Log the payment from the invoice page: the form opens with the invoice and amount filled
      // in, and the day's rate loads (this once stalled after a cross-page navigation).
      await page.getByRole("link", { name: "Log payment" }).click();
      const pay = page.getByRole("dialog");
      await expect(pay.getByRole("heading", { name: "Log a payment" })).toBeVisible(SLOW);
      await expect(pay.getByLabel("Amount the client paid")).toHaveValue(/^500(\.00)?$/);
      await expect(pay.getByText(/Rate for \d{4}-\d{2}-\d{2}/)).toBeVisible(SLOW);
      await expect(page).not.toHaveURL(/new=1/);
      await expect(pay.getByLabel("Breakdown")).toContainText("Net");
      await pay.getByRole("button", { name: "Save" }).click();
      await expect(page.getByText("Payment logged")).toBeVisible(SLOW);

      // The invoice is paid, and the client page shows the money.
      await page.goto(invoiceUrl);
      await expect(page.getByText("Paid", { exact: true }).first()).toBeVisible(SLOW);
      await page.goto("/clients?view=list");
      await page
        .getByRole("link", { name: new RegExp(name) })
        .first()
        .click();
      const money = page.getByRole("region", { name: "Money" });
      await expect(money.getByText("$500.00")).toBeVisible(SLOW);
      await expect(money.getByText("Nothing due")).toBeVisible();
    } finally {
      await cleanUp(page, name);
    }
  });
});

async function appears(locator: Locator): Promise<boolean> {
  return locator
    .first()
    .waitFor({ timeout: 20_000 })
    .then(() => true)
    .catch(() => false);
}

/** Deletes the client (its invoice and payment go with it), then removes it from Trash for good. */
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
