import { createHmac } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { hasOwnerLogin, NEEDS_LOGIN, signInAsOwner } from "./helpers";

/*
 * Phase 4 acceptance, end to end, against the real database: make an API key in Settings → API,
 * use it to create a client, project and task, see the task in the app, check a read-only call
 * is refused without the scope, revoke the key and see it stop working. A webhook pointing at a
 * small receiver inside the test gets a signed test event and a signed client.created. The test
 * deletes its client for good (project and task go with it), its webhook and its key.
 */

type Received = { headers: Record<string, string | string[] | undefined>; body: string };

/** A local HTTP server that records what it receives. */
async function receiver() {
  const got: Received[] = [];
  const server: Server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      got.push({ headers: req.headers, body });
      res.writeHead(200).end("ok");
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as AddressInfo).port;
  return { got, url: `http://127.0.0.1:${port}/hook`, close: () => server.close() };
}

function signedBy(r: Received, secret: string) {
  const header = String(r.headers["pixdesk-signature"] ?? "");
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=")));
  const expected = createHmac("sha256", secret).update(`${parts.t}.${r.body}`).digest("hex");
  return parts.v1 === expected;
}

const SLOW = { timeout: 30_000 };

test.describe("Phase 4 acceptance", () => {
  test.skip(!hasOwnerLogin, NEEDS_LOGIN);
  test.skip(({ isMobile }) => isMobile, "Runs once, on desktop");

  test("API key → create through the API → revoke", async ({ page, request }) => {
    test.skip(
      process.env.E2E_BUILD === "1",
      "A built app only sends webhooks to public https addresses; this test's receiver is local",
    );
    test.setTimeout(420_000);
    const stamp = Date.now().toString(36);
    const name = `E2E API ${stamp}`;
    const keyName = `E2E key ${stamp}`;
    const hookName = `E2E hook ${stamp}`;
    const hooks = await receiver();

    await signInAsOwner(page);
    try {
      // A key with clients, projects and tasks write.
      await open(page, "/settings/api");
      await page.getByRole("button", { name: "New key" }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByLabel("Name").fill(keyName);
      for (const resource of ["Clients", "Projects", "Tasks", "Payments"]) {
        await dialog.getByRole("radiogroup", { name: resource }).getByText("Write").click();
      }
      await dialog.getByRole("button", { name: "Create key" }).click();
      const shown = page.getByTestId("new-api-key");
      await expect(shown).toHaveText(/^pdk_[A-Za-z0-9_-]{43}$/, SLOW);
      const key = (await shown.textContent())!;
      await page.getByRole("button", { name: "I've copied it" }).click();
      await expect(page.getByText(keyName)).toBeVisible(SLOW);

      // A webhook for client.created, pointing at the receiver.
      await open(page, "/settings/webhooks");
      await page.getByRole("button", { name: "Add webhook" }).first().click();
      const form = page.getByRole("dialog");
      await form.getByLabel("Name").fill(hookName);
      await form.getByLabel("URL").fill(hooks.url);
      await form.getByLabel("Client created").check();
      await form.getByRole("button", { name: "Save" }).click();
      const secretBox = page.getByTestId("webhook-secret");
      await expect(secretBox).toHaveText(/^whsec_/, SLOW);
      const secret = (await secretBox.textContent())!;
      await page.getByRole("button", { name: "I've copied it" }).click();
      const hookRow = page.getByRole("listitem", { name: hookName });
      await hookRow.getByRole("button", { name: "Send test" }).click();
      await expect(page.getByText("Test delivered (HTTP 200)")).toBeVisible(SLOW);
      const ping = hooks.got.find((r) => r.headers["pixdesk-event"] === "webhook.test");
      expect(ping && signedBy(ping, secret)).toBe(true);

      const auth = { Authorization: `Bearer ${key}` };
      const me = await request.get("/api/v1/me", { headers: auth });
      expect(me.status()).toBe(200);
      expect((await me.json()).scopes).toEqual([
        "clients:write",
        "projects:write",
        "tasks:write",
        "payments:write",
      ]);

      // Create a client, a project and a task through the API.
      const client = await request.post("/api/v1/clients", {
        headers: auth,
        data: { name, email: `${stamp}@e2e.example.com`, country: "GB", leadSource: "Website" },
      });
      expect(client.status()).toBe(201);
      const clientId = (await client.json()).id as string;

      // The webhook gets a signed client.created with the client in it, within seconds.
      await expect
        .poll(() => hooks.got.find((r) => r.headers["pixdesk-event"] === "client.created"), SLOW)
        .toBeTruthy();
      const created = hooks.got.find((r) => r.headers["pixdesk-event"] === "client.created")!;
      expect(signedBy(created, secret)).toBe(true);
      expect(JSON.parse(created.body)).toMatchObject({
        type: "client.created",
        data: { id: clientId, name, leadSource: "Website" },
      });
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
      const projectId = (await project.json()).id as string;

      // Spec acceptance, the way the n8n workflow does it: a payment is logged, the webhook gets
      // a signed payment.received, and the receiver creates a task through the API.
      const payment = await request.post("/api/v1/payments", {
        headers: auth,
        data: { clientId, projectId, gross: "300.00", currency: "USD" },
      });
      expect(payment.status()).toBe(201);
      await expect
        .poll(() => hooks.got.find((r) => r.headers["pixdesk-event"] === "payment.received"), SLOW)
        .toBeTruthy();
      const received = hooks.got.find((r) => r.headers["pixdesk-event"] === "payment.received")!;
      expect(signedBy(received, secret)).toBe(true);
      const event = JSON.parse(received.body) as {
        data: { clientName: string; projectId: string; gross: { amount: string } };
      };
      expect(event.data.gross.amount).toBe("300.00");
      const thanks = await request.post("/api/v1/tasks", {
        headers: auth,
        data: {
          title: `Thank-you message to ${event.data.clientName}`,
          projectId: event.data.projectId,
          dueAt: "2026-12-31",
        },
      });
      expect(thanks.status()).toBe(201);
      const tasks = await request.get(`/api/v1/tasks?projectId=${projectId}`, { headers: auth });
      expect((await tasks.json()).data.map((x: { title: string }) => x.title)).toContain(
        `Thank-you message to ${name}`,
      );

      // Out of scope, and bad input.
      expect((await request.get("/api/v1/invoices", { headers: auth })).status()).toBe(403);
      const bad = await request.post("/api/v1/tasks", { headers: auth, data: { title: "" } });
      expect(bad.status()).toBe(422);

      // The app shows what the API made, and says where it came from.
      await open(page, `/clients/${clientId}`);
      await expect(page.getByRole("heading", { name })).toBeVisible(SLOW);
      await page.getByRole("tab", { name: "Activity" }).click();
      await expect(page.getByText(`via API: ${keyName}`).first()).toBeVisible(SLOW);

      // Revoke: the key stops working at once.
      await open(page, "/settings/api");
      const row = page.getByRole("listitem").filter({ hasText: keyName });
      await row.getByRole("button", { name: "Revoke" }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Revoke" }).click();
      await expect(row.getByText("Revoked")).toBeVisible(SLOW);
      expect((await request.get("/api/v1/me", { headers: auth })).status()).toBe(401);
      await row.getByRole("button", { name: "Remove" }).click();
      await expect(row).toHaveCount(0, SLOW);
    } finally {
      hooks.close();
      await cleanUp(page, name, keyName, hookName);
    }
  });

  test("lead inbox link → new lead with a note → revoke", async ({ page, request }) => {
    test.setTimeout(300_000);
    const stamp = Date.now().toString(36);
    const name = `E2E Lead ${stamp}`;
    const linkName = `E2E form ${stamp}`;

    await signInAsOwner(page);
    try {
      await open(page, "/settings/integrations");
      await page.getByRole("button", { name: "New lead link" }).first().click();
      const dialog = page.getByRole("dialog");
      await dialog.getByLabel("Name").fill(linkName);
      await dialog.getByLabel("Lead source for new clients").selectOption({ label: "Website" });
      await dialog.getByRole("button", { name: "Create link" }).click();
      const shown = page.getByTestId("inbound-link");
      await expect(shown).toHaveText(/\/api\/hooks\/lead\/pdl_/, SLOW);
      const url = new URL((await shown.textContent())!);
      await page.getByRole("button", { name: "I've copied it" }).click();

      // A website form post (the same fields as the snippet), then the same person again.
      const form = await request.post(url.pathname, {
        form: {
          name,
          email: `${stamp}@lead.example.com`,
          message: "Need server-side GTM",
          _hp: "",
        },
      });
      expect(form.status()).toBe(200);
      const again = await request.post(url.pathname, {
        data: { name, email: `${stamp}@lead.example.com`, message: "Any update?" },
      });
      expect(again.status()).toBe(200);
      expect((await request.post(url.pathname, { data: { name: "No contact" } })).status()).toBe(
        422,
      );

      // One client, New lead from Website, with both messages as notes.
      await open(page, "/clients?view=list");
      await expect(page.getByRole("link", { name: new RegExp(name) })).toHaveCount(1, SLOW);
      await page.getByRole("link", { name: new RegExp(name) }).click();
      await expect(page.getByRole("heading", { name })).toBeVisible(SLOW);
      await page.getByRole("tab", { name: /Notes/ }).click();
      await expect(page.getByText("Need server-side GTM")).toBeVisible(SLOW);
      await expect(page.getByText("Any update?")).toBeVisible(SLOW);

      // Revoked: the link stops working.
      await open(page, "/settings/integrations");
      const row = page.getByRole("listitem").filter({ hasText: linkName });
      await row.getByRole("button", { name: "Revoke" }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Revoke" }).click();
      await expect(row).toHaveCount(0, SLOW);
      expect((await request.post(url.pathname, { data: { email: "x@y.com" } })).status()).toBe(404);
    } finally {
      await cleanUpLead(page, name, linkName);
    }
  });

  test("CSV import → check rows → import → undo", async ({ page }) => {
    test.setTimeout(300_000);
    const stamp = Date.now().toString(36);
    const name = `E2E Import ${stamp}`;
    const csv = [
      "Name,Email,Country,Stage,Tags",
      `${name} A,${stamp}-a@import.example.com,UK,won,e2e`,
      `${name} B,${stamp}-b@import.example.com,Germany,Proposal sent,e2e; import`,
      `"${name} C, Ltd",${stamp}-c@import.example.com,bd,,`,
      `${name} D,not-an-email,US,lead,`,
      `,${stamp}-e@import.example.com,GB,won,`,
    ].join("\r\n");

    await signInAsOwner(page);
    try {
      await open(page, "/settings/data/import");
      await page.getByLabel("CSV file").setInputFiles({
        name: `e2e-${stamp}.csv`,
        mimeType: "text/csv",
        buffer: Buffer.from(`\uFEFF${csv}`, "utf8"),
      });
      await expect(page.getByLabel("Name *")).toHaveValue("0", SLOW);
      await page.getByRole("button", { name: "Check rows" }).click();
      // 3 fine, 1 with the bad email dropped into a note, 1 without a name.
      await expect(page.getByTestId("import-counts")).toHaveText(
        "3 ready · 1 with notes · 0 duplicates · 1 with errors",
        SLOW,
      );
      await page.getByRole("button", { name: "Import 4 rows" }).click();
      await expect(page.getByText("Imported 4 clients")).toBeVisible(SLOW);

      await open(page, "/clients?view=list");
      await expect(page.getByRole("link", { name: new RegExp(name) })).toHaveCount(4, SLOW);

      // Payments for one of them: fees and the day's rate are worked out; a bad amount is refused.
      const today = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka" }).format(new Date());
      await open(page, "/settings/data/import");
      await page.getByLabel("What's in the file").selectOption("payments");
      await page.getByLabel("CSV file").setInputFiles({
        name: `e2e-pay-${stamp}.csv`,
        mimeType: "text/csv",
        buffer: Buffer.from(
          [
            "Client,Date,Amount,Currency",
            `${name} A,${today},$500.00,`,
            `${name} B,${today},abc,USD`,
          ].join("\n"),
        ),
      });
      await page.getByRole("button", { name: "Check rows" }).click();
      await expect(page.getByTestId("import-counts")).toHaveText(
        "1 ready · 0 with notes · 0 duplicates · 1 with errors",
        SLOW,
      );
      await page.getByRole("button", { name: "Import 1 rows" }).click();
      await expect(page.getByText("Imported 1 payments")).toBeVisible(SLOW);
      await open(page, "/settings/data/import");
      const payImport = page.getByRole("listitem").filter({ hasText: `e2e-pay-${stamp}.csv` });
      await payImport.getByRole("button", { name: "Undo" }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Undo" }).click();
      await expect(page.getByText("Undone: 1 rows moved to Trash")).toBeVisible(SLOW);

      // Undo moves exactly those four to Trash.
      await open(page, "/settings/data/import");
      const recent = page.getByRole("listitem").filter({ hasText: `e2e-${stamp}.csv` });
      await recent.getByRole("button", { name: "Undo" }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Undo" }).click();
      await expect(page.getByText("Undone: 4 rows moved to Trash")).toBeVisible(SLOW);
      await open(page, "/clients?view=list");
      await expect(page.getByRole("link", { name: new RegExp(name) })).toHaveCount(0, SLOW);
    } finally {
      await purgeFromTrash(page, name);
    }
  });
});

/** Deletes for good every Trash row whose text contains `text` (re-counting after each). */
async function purgeFromTrash(page: Page, text: string) {
  await open(page, "/settings/trash");
  const rows = page.getByRole("listitem").filter({ hasText: text });
  for (let i = 0; i < 12; i++) {
    await page.waitForLoadState("networkidle");
    const before = await rows.count();
    if (!before) break;
    await rows.first().getByRole("button", { name: "Delete forever" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete forever" }).click();
    await expect(rows)
      .toHaveCount(before - 1, { timeout: 15_000 })
      .catch(() => {});
  }
  await expect(rows).toHaveCount(0, SLOW);
}

async function cleanUpLead(page: Page, name: string, linkName: string) {
  await open(page, "/settings/integrations");
  const link = page.getByRole("listitem").filter({ hasText: linkName });
  if (await appears(link)) {
    await link.getByRole("button", { name: "Revoke" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Revoke" }).click();
  }
  await open(page, "/clients?view=list");
  const client = page.getByRole("link", { name: new RegExp(name) });
  if (await appears(client)) {
    await client.first().click();
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Delete", exact: true }).first().click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
    await expect(page).toHaveURL(/\/clients$/, SLOW);
  }
  await open(page, "/settings/trash");
  const row = page.getByRole("listitem").filter({ hasText: name });
  if (await appears(row)) {
    await row.first().getByRole("button", { name: "Delete forever" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete forever" }).click();
    await expect(row).toHaveCount(0, SLOW);
  }
}

/** Goes to a page and waits until it is interactive (a click before hydration does nothing). */
async function open(page: Page, url: string) {
  await page.goto(url);
  await page.waitForLoadState("networkidle");
}

async function appears(locator: Locator) {
  return locator
    .first()
    .waitFor({ state: "visible", timeout: 10_000 })
    .then(() => true)
    .catch(() => false);
}

/** Deletes the test client (its project and task go with it) for good, its webhook and its key. */
async function cleanUp(page: Page, name: string, keyName: string, hookName: string) {
  await open(page, "/settings/webhooks");
  const hook = page.getByRole("listitem", { name: hookName });
  if (await appears(hook)) {
    await hook.getByRole("button", { name: "Delete" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
    await expect(hook).toHaveCount(0, SLOW);
  }
  await open(page, "/settings/api");
  const key = page.getByRole("listitem").filter({ hasText: keyName });
  if (await appears(key.getByRole("button", { name: "Revoke" }))) {
    await key.getByRole("button", { name: "Revoke" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Revoke" }).click();
  }
  if (await appears(key.getByRole("button", { name: "Remove" }))) {
    await key.getByRole("button", { name: "Remove" }).click();
  }
  await open(page, "/clients?view=list");
  const link = page.getByRole("link", { name: new RegExp(name) });
  if (await appears(link)) {
    await link.first().click();
    await page.getByRole("button", { name: "Delete", exact: true }).first().click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
    await expect(page).toHaveURL(/\/clients$/, SLOW);
  }
  await open(page, "/settings/trash");
  const row = page.getByRole("listitem").filter({ hasText: name });
  if (await appears(row)) {
    await row.first().getByRole("button", { name: "Delete forever" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete forever" }).click();
    await expect(row).toHaveCount(0, SLOW);
  }
}
