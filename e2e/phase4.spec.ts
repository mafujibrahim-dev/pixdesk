import { expect, test, type Locator, type Page } from "@playwright/test";
import { hasOwnerLogin, NEEDS_LOGIN, signInAsOwner } from "./helpers";

/*
 * Phase 4 acceptance, end to end, against the real database: make an API key in Settings → API,
 * use it to create a client, project and task, see the task in the app, check a read-only call
 * is refused without the scope, revoke the key and see it stop working. The test deletes its
 * client for good (project and task go with it) and removes its key at the end.
 */

const SLOW = { timeout: 30_000 };

test.describe("Phase 4 acceptance", () => {
  test.skip(!hasOwnerLogin, NEEDS_LOGIN);
  test.skip(({ isMobile }) => isMobile, "Runs once, on desktop");

  test("API key → create through the API → revoke", async ({ page, request }) => {
    test.setTimeout(300_000);
    const stamp = Date.now().toString(36);
    const name = `E2E API ${stamp}`;
    const keyName = `E2E key ${stamp}`;

    await signInAsOwner(page);
    try {
      // A key with clients, projects and tasks write.
      await page.goto("/settings/api");
      await page.getByRole("button", { name: "New key" }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByLabel("Name").fill(keyName);
      for (const resource of ["Clients", "Projects", "Tasks"]) {
        await dialog.getByRole("radiogroup", { name: resource }).getByText("Write").click();
      }
      await dialog.getByRole("button", { name: "Create key" }).click();
      const shown = page.getByTestId("new-api-key");
      await expect(shown).toHaveText(/^pdk_[A-Za-z0-9_-]{43}$/, SLOW);
      const key = (await shown.textContent())!;
      await page.getByRole("button", { name: "I've copied it" }).click();
      await expect(page.getByText(keyName)).toBeVisible(SLOW);

      const auth = { Authorization: `Bearer ${key}` };
      const me = await request.get("/api/v1/me", { headers: auth });
      expect(me.status()).toBe(200);
      expect((await me.json()).scopes).toEqual(["clients:write", "projects:write", "tasks:write"]);

      // Create a client, a project and a task through the API.
      const client = await request.post("/api/v1/clients", {
        headers: auth,
        data: { name, email: `${stamp}@e2e.example.com`, country: "GB", leadSource: "Website" },
      });
      expect(client.status()).toBe(201);
      const clientId = (await client.json()).id as string;
      const project = await request.post("/api/v1/projects", {
        headers: auth,
        data: { clientId, title: `${name} project`, currency: "USD", value: "300.00" },
      });
      expect(project.status()).toBe(201);
      expect((await project.json()).value).toEqual({ amount: "300.00", currency: "USD" });
      const task = await request.post("/api/v1/tasks", {
        headers: auth,
        data: { title: `${name} task`, projectId: (await project.json()).id, dueAt: "2026-12-31" },
      });
      expect(task.status()).toBe(201);

      // Out of scope, and bad input.
      expect((await request.get("/api/v1/payments", { headers: auth })).status()).toBe(403);
      const bad = await request.post("/api/v1/tasks", { headers: auth, data: { title: "" } });
      expect(bad.status()).toBe(422);

      // The app shows what the API made, and says where it came from.
      await page.goto(`/clients/${clientId}`);
      await expect(page.getByRole("heading", { name })).toBeVisible(SLOW);
      await page.getByRole("tab", { name: "Activity" }).click();
      await expect(page.getByText(`via API: ${keyName}`).first()).toBeVisible(SLOW);

      // Revoke: the key stops working at once.
      await page.goto("/settings/api");
      const row = page.getByRole("listitem").filter({ hasText: keyName });
      await row.getByRole("button", { name: "Revoke" }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Revoke" }).click();
      await expect(row.getByText("Revoked")).toBeVisible(SLOW);
      expect((await request.get("/api/v1/me", { headers: auth })).status()).toBe(401);
      await row.getByRole("button", { name: "Remove" }).click();
      await expect(row).toHaveCount(0, SLOW);
    } finally {
      await cleanUp(page, name, keyName);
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

/** Deletes the test client (its project and task go with it) for good, and its key. */
async function cleanUp(page: Page, name: string, keyName: string) {
  await page.goto("/settings/api");
  const key = page.getByRole("listitem").filter({ hasText: keyName });
  if (await appears(key.getByRole("button", { name: "Revoke" }))) {
    await key.getByRole("button", { name: "Revoke" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Revoke" }).click();
  }
  if (await appears(key.getByRole("button", { name: "Remove" }))) {
    await key.getByRole("button", { name: "Remove" }).click();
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
  const row = page.getByRole("listitem").filter({ hasText: name });
  if (await appears(row)) {
    await row.first().getByRole("button", { name: "Delete forever" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete forever" }).click();
    await expect(row).toHaveCount(0, SLOW);
  }
}
