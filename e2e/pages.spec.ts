import { expect, test, type Page } from "@playwright/test";
import { hasOwnerLogin, NEEDS_LOGIN, signInAsOwner } from "./helpers";

/*
 * Opens every page at desktop and phone size, reading only. Each must answer without a server
 * error, run without a browser error (a hydration mismatch counts: it can swallow clicks), and
 * fit the screen's width.
 */
const PAGES = [
  "/dashboard",
  "/my-day",
  "/clients",
  "/clients?view=list",
  "/projects",
  "/time",
  "/calendar",
  "/invoices",
  "/invoices/new",
  "/invoices/retainers",
  "/payments",
  "/expenses",
  "/analytics",
  "/settings",
  "/settings/business",
  "/settings/money",
  "/settings/security",
  "/settings/templates",
  "/settings/data",
  "/settings/data/import",
  "/settings/api",
  "/settings/integrations",
  "/settings/telegram",
  "/settings/webhooks",
  "/settings/trash",
];

/** A list page and the pattern of the detail links on it: the first one is opened too. */
const DETAILS: [string, RegExp][] = [
  ["/clients?view=list", /^\/clients\/[0-9a-f-]{36}$/],
  ["/projects", /^\/projects\/[0-9a-f-]{36}$/],
  ["/invoices", /^\/invoices\/[0-9a-f-]{36}$/],
];

/** How far the page is wider than the screen, and the outermost elements sticking out. */
function overflow(page: Page) {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const extra = document.documentElement.scrollWidth - width;
    if (extra <= 1) return null;
    const out: string[] = [];
    for (const el of document.querySelectorAll("body *")) {
      const box = el.getBoundingClientRect();
      if (box.width === 0 || box.right <= width + 1) continue;
      // Content inside its own scroll area doesn't widen the page.
      let p = el.parentElement;
      let clipped = false;
      while (p && p !== document.body) {
        if (getComputedStyle(p).overflowX !== "visible") clipped = true;
        p = p.parentElement;
      }
      if (!clipped) out.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 70)}`);
    }
    return `${extra}px too wide: ${out.slice(0, 3).join(" | ")}`;
  });
}

test.describe("every page", () => {
  test.skip(!hasOwnerLogin, NEEDS_LOGIN);

  test("opens without errors and fits the screen", async ({ page }) => {
    test.setTimeout(600_000);
    const problems: string[] = [];
    let at = "sign-in";
    page.on("pageerror", (e) => problems.push(`${at}: browser error: ${e.message.slice(0, 400)}`));
    page.on("console", (m) => {
      if (m.type() === "error") problems.push(`${at}: console: ${m.text().slice(0, 400)}`);
    });

    await signInAsOwner(page);
    const visit = async (path: string) => {
      at = path;
      const res = await page.goto(path);
      if (!res || res.status() >= 400) problems.push(`${path}: HTTP ${res?.status()}`);
      await page.waitForLoadState("networkidle");
      if (new URL(page.url()).pathname !== path.split("?")[0]) {
        problems.push(`${path}: ended up on ${new URL(page.url()).pathname}`);
      }
      const wide = await overflow(page);
      if (wide) problems.push(`${path}: ${wide}`);
    };

    for (const path of PAGES) await visit(path);
    for (const [list, pattern] of DETAILS) {
      at = list;
      await page.goto(list);
      await page.waitForLoadState("networkidle");
      const hrefs = await page
        .locator("main a[href]")
        .evaluateAll((links) => links.map((a) => a.getAttribute("href") ?? ""));
      const detail = hrefs.find((h) => pattern.test(h));
      if (detail) await visit(detail);
      else problems.push(`${list}: no detail link found`);
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });
});
