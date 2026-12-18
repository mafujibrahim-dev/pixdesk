import { describe, expect, it } from "vitest";
import {
  addDaysKey,
  formatClock,
  formatDuration,
  hoursText,
  isDayKey,
  parseDuration,
  secondsBetween,
  timeTotals,
  weekDays,
  weekStart,
} from "./timekeeping";

describe("parseDuration", () => {
  it.each([
    ["1h 30m", 5400],
    ["1h30", 5400],
    ["1h30m", 5400],
    ["90m", 5400],
    ["90 min", 5400],
    ["45 minutes", 2700],
    ["1:30", 5400],
    ["0:05", 300],
    ["1.5", 5400],
    ["2", 7200],
    ["2h", 7200],
    ["2 hours", 7200],
    ["0.25", 900],
    [" 1H 5M ", 3900],
  ])("%s → %i s", (text, secs) => expect(parseDuration(text)).toBe(secs));

  it.each(["", "abc", "0", "0m", "-1", "25", "1:75", "h", "1.5.2"])("rejects %j", (text) =>
    expect(parseDuration(text)).toBeNull(),
  );
});

describe("formatting", () => {
  it("formats durations", () => {
    expect(formatDuration(0)).toBe("0m");
    expect(formatDuration(30)).toBe("<1m");
    expect(formatDuration(2700)).toBe("45m");
    expect(formatDuration(7200)).toBe("2h");
    expect(formatDuration(5460)).toBe("1h 31m");
    expect(formatDuration(3900)).toBe("1h 05m");
  });
  it("formats a running clock", () => {
    expect(formatClock(249)).toBe("0:04:09");
    expect(formatClock(43200)).toBe("12:00:00");
    expect(formatClock(-3)).toBe("0:00:00");
  });
  it("gives hours with two decimals", () => {
    expect(hoursText(5400)).toBe("1.50");
    expect(hoursText(1000)).toBe("0.28");
    expect(hoursText(0)).toBe("0.00");
  });
  it("counts whole seconds, never negative", () => {
    const a = new Date("2026-12-18T10:00:00.900Z");
    expect(secondsBetween(a, new Date("2026-12-18T10:01:00.100Z"))).toBe(59);
    expect(secondsBetween(a, new Date("2026-12-18T09:00:00Z"))).toBe(0);
  });
});

describe("weeks", () => {
  it("starts on Sunday", () => {
    expect(weekStart("2026-12-18")).toBe("2026-12-13"); // Friday → Sunday before
    expect(weekStart("2026-12-13")).toBe("2026-12-13");
    expect(weekStart("2027-01-02")).toBe("2026-12-27"); // across the year
  });
  it("lists 7 days and shifts days", () => {
    expect(weekDays("2026-12-27")).toEqual([
      "2026-12-27",
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
    ]);
    expect(addDaysKey("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDaysKey("2026-03-01", -1)).toBe("2026-02-28");
  });
  it("checks day keys", () => {
    expect(isDayKey("2026-02-28")).toBe(true);
    expect(isDayKey("2026-02-30")).toBe(false);
    expect(isDayKey("2026-2-3")).toBe(false);
    expect(isDayKey(undefined)).toBe(false);
  });
});

describe("timeTotals", () => {
  it("splits billable and adds per day", () => {
    const t = timeTotals([
      { day: "2026-12-13", seconds: 3600, billable: true },
      { day: "2026-12-13", seconds: 1800, billable: false },
      { day: "2026-12-14", seconds: 900, billable: true },
    ]);
    expect(t.billable).toBe(4500);
    expect(t.other).toBe(1800);
    expect(t.total).toBe(6300);
    expect(t.byDay.get("2026-12-13")).toBe(5400);
  });
});
