import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { gunzipSync, strFromU8 } from "fflate";
import { hasOwnerLogin, NEEDS_LOGIN, signInAsOwner } from "./helpers";

/** Backups this run made; e2e/global-teardown.ts removes exactly these afterwards. */
const CREATED_BACKUPS = "test-results/created-backups.txt";

test.describe("backups (M3)", () => {
  test.skip(!hasOwnerLogin, NEEDS_LOGIN);
  test.skip(({ isMobile }) => isMobile, "Runs once, on desktop");

  test("Back up now → listed → the download opens as a PixDesk backup", async ({ page }) => {
    test.setTimeout(120_000);
    await signInAsOwner(page);
    await page.goto("/settings/data");
    await page.waitForLoadState("networkidle");
    const downloads = page.getByRole("link", { name: "Download", exact: true });
    const before = await downloads
      .first()
      .getAttribute("href")
      .catch(() => null);

    await page.getByRole("button", { name: "Back up now" }).first().click();
    await expect(page.getByText("Backup saved")).toBeVisible({ timeout: 60_000 });
    // The newest backup is listed first.
    await expect(downloads.first()).not.toHaveAttribute("href", before ?? "", { timeout: 30_000 });
    const href = (await downloads.first().getAttribute("href"))!;
    const id = href.split("/").pop()!;
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    mkdirSync("test-results", { recursive: true });
    appendFileSync(CREATED_BACKUPS, `${id}\n`);

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      downloads.first().click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^pixdesk-.+-manual\.json\.gz$/);
    const file = JSON.parse(strFromU8(gunzipSync(readFileSync((await download.path())!)))) as {
      format: string;
      version: number;
      counts: Record<string, number>;
    };
    expect(file.format).toBe("pixdesk-backup");
    expect(file.version).toBe(2);
    expect(file.counts.clients).toBeGreaterThan(0);
  });
});
