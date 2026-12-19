import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { API_ROUTES, matchRoute, routeKey } from "./api-routes";

/**
 * The middleware lets every /api/* request through without a session, so each route under
 * src/app/api must check credentials itself, through one of these functions.
 */
const GUARDS = ["handleApi(", "handleCron(", "handleLeadHook(", "handleTelegram(", "calendarFeed("];

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return routeFiles(full);
    return /^route\.tsx?$/.test(name) ? [full] : [];
  });
}

describe("API routes", () => {
  it("every route under src/app/api checks credentials itself", () => {
    const files = routeFiles(join(process.cwd(), "src/app/api"));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const code = readFileSync(file, "utf8");
      expect(
        GUARDS.some((g) => code.includes(g)),
        `${file} has no credential check`,
      ).toBe(true);
    }
  });

  it("every documented endpoint has a handler, and no handler is undocumented", () => {
    const router = readFileSync(join(process.cwd(), "src/server/api/router.ts"), "utf8");
    const handled = [...router.matchAll(/^\s+"((?:GET|POST|PATCH|DELETE) \/[^"]*)":/gm)].map(
      (m) => m[1],
    );
    expect(handled.sort()).toEqual(API_ROUTES.map(routeKey).sort());
  });

  it("matches paths and reports other methods", () => {
    const m = matchRoute(API_ROUTES, "GET", "/tasks/abc");
    expect(m && "route" in m && m.params).toEqual({ id: "abc" });
    expect(matchRoute(API_ROUTES, "PUT", "/tasks/abc")).toEqual({
      allowed: ["GET", "PATCH", "DELETE"],
    });
    expect(matchRoute(API_ROUTES, "GET", "/vault")).toBeNull();
    const send = matchRoute(API_ROUTES, "POST", "/invoices/x/send");
    expect(send && "route" in send && send.route.path).toBe("/invoices/:id/send");
  });
});
