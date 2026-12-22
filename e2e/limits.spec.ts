import { randomInt } from "node:crypto";
import { type APIRequestContext, expect, test } from "@playwright/test";
import { config } from "dotenv";
import mysql from "mysql2/promise";
import { freshCode, hasOwnerLogin, NEEDS_LOGIN, signInAsOwner } from "./helpers";

/*
 * Attacks the sign-in the way a stranger would. Attempts are counted in the database, so neither a
 * restart nor a faked address starts the count over, and guessing can't lock out a browser that
 * has signed in before.
 */
async function forgetAttempts() {
  config({ path: ".env.local", quiet: true });
  const conn = await mysql.createConnection({ uri: process.env.DATABASE_URL! });
  try {
    await conn.query("delete from rate_limits");
  } finally {
    await conn.end();
  }
}

test.describe("sign-in limits", () => {
  test.skip(!hasOwnerLogin, NEEDS_LOGIN);
  test.skip(({ isMobile }) => isMobile, "Runs once, on desktop");
  test.beforeAll(forgetAttempts);
  test.afterAll(forgetAttempts); // Or your own next sign-in here would have to wait.

  /** Posts a sign-in form; returns where the answer sends the browser. */
  const post = async (req: APIRequestContext, path: string, form: Record<string, string>) => {
    const from = Array.from({ length: 4 }, () => randomInt(1, 255)).join(".");
    const res = await req.post(path, {
      form,
      maxRedirects: 0,
      headers: { "x-forwarded-for": from, "x-real-ip": from },
    });
    expect(res.status()).toBe(303);
    return res.headers()["location"]!.replace(/^https?:\/\/[^/]+/, "");
  };
  const mine = () => ({ email: process.env.ALLOWED_EMAIL!, password: process.env.E2E_PASSWORD! });

  test("wrong codes stay counted across new sign-ins", async ({ browser, baseURL }) => {
    const thief = await browser.newContext({ baseURL }); // Knows the password, not the code.
    try {
      for (let round = 1; round <= 2; round++) {
        expect(await post(thief.request, "/auth/login", mine())).toBe("/login/mfa");
        const html = await (await thief.request.get("/login/mfa")).text();
        const factorId = /<option value="([0-9a-f-]{36})"[^>]*>e2e<\/option>/.exec(html)![1]!;
        for (let i = 1; i <= 5; i++) {
          const to = await post(thief.request, "/auth/code", {
            step: "mfa",
            factorId,
            code: "000000",
          });
          expect(to).toContain(i < 5 ? "/login/mfa?e=code" : "/login?e=locked");
        }
      }
      // 10 wrong codes in: the right one is refused too, until the hour is over.
      expect(await post(thief.request, "/auth/login", mine())).toBe("/login/mfa");
      const html = await (await thief.request.get("/login/mfa")).text();
      const factorId = /<option value="([0-9a-f-]{36})"[^>]*>e2e<\/option>/.exec(html)![1]!;
      const code = await freshCode(process.env.E2E_TOTP_SECRET!);
      expect(await post(thief.request, "/auth/code", { step: "mfa", factorId, code })).toContain(
        "e=wait",
      );
    } finally {
      await thief.close();
      await forgetAttempts();
    }
  });

  test("a flood from faked addresses is stopped, and doesn't lock you out", async ({
    page,
    browser,
    baseURL,
  }) => {
    test.setTimeout(150_000);
    await signInAsOwner(page, { fresh: true }); // This browser is known from now on.
    const stranger = await browser.newContext({ baseURL });
    try {
      const guesses = await Promise.all(
        Array.from({ length: 45 }, () =>
          post(stranger.request, "/auth/login", { ...mine(), password: "wrong-guess" }),
        ),
      );
      expect(guesses.filter((to) => to.includes("e=invalid"))).toHaveLength(30);
      expect(guesses.filter((to) => to.includes("e=wait"))).toHaveLength(15);
      // Even the right password has to wait, from a browser that never signed in.
      expect(await post(stranger.request, "/auth/login", mine())).toContain("e=wait");
    } finally {
      await stranger.close();
    }
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login$/);
    await signInAsOwner(page, { fresh: true });
    await expect(page).toHaveURL(/\/dashboard$/);
  });
});
