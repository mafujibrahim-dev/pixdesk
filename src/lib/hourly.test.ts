import { describe, expect, it } from "vitest";
import { lineAmount } from "./invoice";
import { availableSeconds, hoursQtyMilli, perHour, timeLines, workDaysBetween } from "./hourly";

describe("acceptance: effective hourly rate = value ÷ hours", () => {
  it("divides a fixed price by the hours logged", () => {
    expect(perHour(50_000n, 12.5 * 3600)).toBe(4_000n); // $500 ÷ 12.5 h = $40/h
    expect(perHour(100_00n, 3 * 3600)).toBe(3_333n); // $100 ÷ 3 h = $33.33
    expect(perHour(200_00n, 3 * 3600)).toBe(6_667n); // half up
    expect(perHour(50_000n, 0)).toBeNull();
  });
});

describe("billing time", () => {
  it("bills exact minutes as thousandths of an hour", () => {
    expect(hoursQtyMilli(5400)).toBe(1500);
    expect(hoursQtyMilli(91 * 60)).toBe(1517); // 1h 31m
    expect(hoursQtyMilli(10)).toBe(3);
    expect(hoursQtyMilli(1)).toBe(1); // never zero
    // 1.5 h × $40 = $60
    expect(lineAmount(hoursQtyMilli(5400), 4_000n)).toBe(6_000n);
  });

  it("groups time per task, untasked time last, or in one line", () => {
    const entries = [
      { id: "a", seconds: 3600, taskId: null, taskTitle: null },
      { id: "b", seconds: 1800, taskId: "t1", taskTitle: "Data layer" },
      { id: "c", seconds: 900, taskId: "t1", taskTitle: "Data layer" },
    ];
    expect(timeLines(entries, "task", "GA4")).toEqual([
      { description: "GA4: Data layer", seconds: 2700, entryIds: ["b", "c"] },
      { description: "GA4", seconds: 3600, entryIds: ["a"] },
    ]);
    expect(timeLines(entries, "total", "GA4")).toEqual([
      { description: "GA4", seconds: 6300, entryIds: ["a", "b", "c"] },
    ]);
  });
});

describe("capacity", () => {
  const sunThu = [0, 1, 2, 3, 4];
  it("counts work days in December 2026 (Sun–Thu)", () => {
    // Dec 2026: 1 Dec is a Tuesday; 31 days → 23 Sun–Thu days
    expect(workDaysBetween("2026-12-01", "2026-12-31", sunThu)).toBe(23);
    expect(workDaysBetween("2026-12-18", "2026-12-19", sunThu)).toBe(0); // Fri–Sat
  });
  it("multiplies by the working hours per day", () => {
    expect(availableSeconds("2026-12-13", "2026-12-19", sunThu, 360)).toBe(5 * 6 * 3600);
  });
});
