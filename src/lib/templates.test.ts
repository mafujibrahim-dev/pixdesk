import { describe, expect, it } from "vitest";
import { addWorkDays, STARTER_TEMPLATES, workDaysAfter } from "./templates";

const sunThu = [0, 1, 2, 3, 4];

describe("template due dates count work days", () => {
  // 17 Dec 2026 is a Thursday; 18–19 are Fri–Sat (off).
  it("skips non-work days", () => {
    expect(addWorkDays("2026-12-17", 0, sunThu)).toBe("2026-12-17");
    expect(addWorkDays("2026-12-17", 1, sunThu)).toBe("2026-12-20"); // Sunday
    expect(addWorkDays("2026-12-17", 5, sunThu)).toBe("2026-12-24"); // Thursday
  });
  it("moves a start on a day off to the next work day", () => {
    expect(addWorkDays("2026-12-18", 0, sunThu)).toBe("2026-12-20");
    expect(addWorkDays("2026-12-19", 2, sunThu)).toBe("2026-12-22");
  });
  it("round-trips with workDaysAfter", () => {
    for (const n of [0, 1, 4, 9]) {
      expect(workDaysAfter("2026-12-17", addWorkDays("2026-12-17", n, sunThu), sunThu)).toBe(n);
    }
    expect(workDaysAfter("2026-12-17", "2026-12-10", sunThu)).toBe(0);
  });
});

describe("starter templates", () => {
  it("are the three from the spec, each with tasks", () => {
    expect(STARTER_TEMPLATES.map((t) => t.name)).toEqual([
      "GTM + GA4 setup",
      "Meta CAPI server-side",
      "Google Ads audit",
    ]);
    for (const t of STARTER_TEMPLATES) expect(t.tasks.length).toBeGreaterThan(3);
  });
});
