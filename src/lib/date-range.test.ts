import { describe, expect, it } from "vitest";
import { addDays, addMonths, isMonth, monthLabel, monthRange, recentMonths } from "./date-range";

describe("date ranges", () => {
  it("moves across years", () => {
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2027-01", -1)).toBe("2026-12");
    expect(addMonths("2026-03", -14)).toBe("2025-01");
  });

  it("gives full months, leap years included", () => {
    expect(monthRange("2028-02")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(monthRange("2027-02")).toEqual({ from: "2027-02-01", to: "2027-02-28" });
    expect(monthRange("2026-12")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
  });

  it("lists recent months newest first", () => {
    expect(recentMonths("2027-01-15", 3)).toEqual([
      ["2027-01", "Jan 2027"],
      ["2026-12", "Dec 2026"],
      ["2026-11", "Nov 2026"],
    ]);
    expect(monthLabel("2026-05")).toBe("May 2026");
  });

  it("validates months and adds days", () => {
    expect(isMonth("2026-12")).toBe(true);
    expect(isMonth("2026-13")).toBe(false);
    expect(isMonth(undefined)).toBe(false);
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });
});
