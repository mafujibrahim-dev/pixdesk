import { describe, expect, it } from "vitest";
import {
  dayInMonth,
  dueRuns,
  firstAfter,
  firstOnOrAfter,
  firstRepeat,
  stepMonths,
} from "./recurring";

describe("monthly dates", () => {
  it("clamps to the end of short months and keeps the anchor day", () => {
    expect(dayInMonth("2027-02", 31)).toBe("2027-02-28");
    expect(dayInMonth("2028-02", 30)).toBe("2028-02-29");
    // 31 Jan → 28 Feb → 31 Mar: the anchor survives the short month.
    expect(stepMonths("2027-01-31", 1, 31)).toBe("2027-02-28");
    expect(stepMonths("2027-02-28", 1, 31)).toBe("2027-03-31");
    expect(stepMonths("2026-12-05", 1, 5)).toBe("2027-01-05");
  });

  it("finds the first date on or after / after a day", () => {
    expect(firstOnOrAfter("2026-12-18", 20)).toBe("2026-12-20");
    expect(firstOnOrAfter("2026-12-20", 20)).toBe("2026-12-20");
    expect(firstOnOrAfter("2026-12-21", 20)).toBe("2027-01-20");
    expect(firstAfter("2026-12-20", 20)).toBe("2027-01-20");
    expect(firstAfter("2026-12-19", 20)).toBe("2026-12-20");
  });
});

describe("retainer catch-up", () => {
  it("runs nothing before the date", () => {
    expect(dueRuns("2026-12-20", 20, "2026-12-19")).toEqual({ runs: [], nextOn: "2026-12-20" });
  });

  it("runs on the day and moves a month on", () => {
    expect(dueRuns("2026-12-20", 20, "2026-12-20")).toEqual({
      runs: ["2026-12-20"],
      nextOn: "2027-01-20",
    });
  });

  it("catches up on missed months, oldest first, across a year end", () => {
    expect(dueRuns("2026-11-05", 5, "2027-01-10")).toEqual({
      runs: ["2026-11-05", "2026-12-05", "2027-01-05"],
      nextOn: "2027-02-05",
    });
  });

  it("caps the catch-up and still ends in the future", () => {
    const r = dueRuns("2020-01-01", 1, "2026-12-18", 3);
    expect(r.runs).toEqual(["2020-01-01", "2020-02-01", "2020-03-01"]);
    expect(r.nextOn).toBe("2027-01-01");
  });
});

describe("monthly expenses", () => {
  it("repeats a month after the date, never in the past", () => {
    // Spent on 10 Dec, today 18 Dec: next copy on 10 Jan.
    expect(firstRepeat("2026-12-10", "2026-12-18")).toBe("2027-01-10");
    // Spent long ago: no back-fill, next copy is the next 10th from today.
    expect(firstRepeat("2026-06-10", "2026-12-18")).toBe("2027-01-10");
    expect(firstRepeat("2026-06-25", "2026-12-18")).toBe("2026-12-25");
    // Spent on the 31st: clamps in short months.
    expect(firstRepeat("2027-01-31", "2027-01-31")).toBe("2027-02-28");
  });
});
