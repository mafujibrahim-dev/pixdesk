import { describe, expect, it } from "vitest";
import {
  deadlineReminder,
  lastOfMonth,
  retainerRuns,
  shiftView,
  viewRange,
  weeksOf,
  workDayBefore,
} from "./calendar";

const sunThu = [0, 1, 2, 3, 4];

describe("acceptance: deadline reminders 1 day before, on the day and overdue, once each", () => {
  it("fires 'soon' from the work day before", () => {
    // Deadline Tue 22 Dec 2026 → reminder on Mon 21.
    expect(deadlineReminder("p", "2026-12-22", "2026-12-20", sunThu)).toBeNull();
    expect(deadlineReminder("p", "2026-12-22", "2026-12-21", sunThu)?.kind).toBe("soon");
    expect(deadlineReminder("p", "2026-12-22", "2026-12-22", sunThu)?.kind).toBe("today");
    expect(deadlineReminder("p", "2026-12-22", "2026-12-23", sunThu)?.kind).toBe("overdue");
  });
  it("skips the weekend: a Sunday deadline is flagged on Thursday", () => {
    expect(workDayBefore("2026-12-20", sunThu)).toBe("2026-12-17");
    expect(deadlineReminder("p", "2026-12-20", "2026-12-17", sunThu)?.kind).toBe("soon");
    expect(deadlineReminder("p", "2026-12-20", "2026-12-16", sunThu)).toBeNull();
  });
  it("uses one key per kind and deadline, so each fires once and a moved deadline fires again", () => {
    const a = deadlineReminder("p", "2026-12-22", "2026-12-23", sunThu)!.key;
    const b = deadlineReminder("p", "2026-12-22", "2026-12-28", sunThu)!.key;
    expect(a).toBe(b);
    expect(deadlineReminder("p", "2026-12-29", "2026-12-30", sunThu)!.key).not.toBe(a);
  });
});

describe("calendar ranges", () => {
  it("month grid spans whole Sunday-first weeks", () => {
    expect(viewRange("month", "2026-12-18")).toEqual({ from: "2026-11-29", to: "2027-01-02" });
    expect(weeksOf("2026-11-29", "2027-01-02")).toHaveLength(5);
  });
  it("week and agenda", () => {
    expect(viewRange("week", "2026-12-18")).toEqual({ from: "2026-12-13", to: "2026-12-19" });
    expect(viewRange("agenda", "2026-02-10")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(lastOfMonth("2028-02-03")).toBe("2028-02-29");
  });
  it("moves by a month or a week", () => {
    expect(shiftView("month", "2026-12-18", 1)).toBe("2027-01-01");
    expect(shiftView("month", "2026-01-31", -1)).toBe("2025-12-01");
    expect(shiftView("week", "2026-12-18", -1)).toBe("2026-12-11");
  });
});

describe("retainer runs", () => {
  it("lists the next run and the following months in range", () => {
    expect(retainerRuns("2026-12-05", 5, "2026-11-29", "2027-02-10")).toEqual([
      "2026-12-05",
      "2027-01-05",
      "2027-02-05",
    ]);
    expect(retainerRuns("2026-12-05", 5, "2027-01-01", "2027-01-31")).toEqual(["2027-01-05"]);
  });
});
