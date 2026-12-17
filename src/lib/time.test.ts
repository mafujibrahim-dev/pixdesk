import { describe, expect, it } from "vitest";
import { isWorkDay, localDateKey, localDayBounds, localTimeLabel, todayKey } from "./time";

describe("Dhaka day boundaries", () => {
  it("rolls 'today' over at Dhaka midnight, not UTC midnight", () => {
    // 17:59 UTC on 16 Dec = 23:59 in Dhaka (UTC+6): still the 16th.
    expect(todayKey(new Date("2026-12-16T17:59:00Z"))).toBe("2026-12-16");
    // 18:00 UTC on 16 Dec = 00:00 on the 17th in Dhaka, while UTC still says the 16th.
    expect(todayKey(new Date("2026-12-16T18:00:00Z"))).toBe("2026-12-17");
  });

  it("returns the UTC instants of the Dhaka day", () => {
    const { start, end } = localDayBounds(new Date("2026-12-17T03:00:00Z"));
    expect(start.toISOString()).toBe("2026-12-16T18:00:00.000Z");
    expect(end.toISOString()).toBe("2026-12-17T18:00:00.000Z");
  });

  it("puts an instant just after Dhaka midnight in the new day", () => {
    const { start } = localDayBounds(new Date("2026-12-16T18:00:01Z"));
    expect(start.toISOString()).toBe("2026-12-16T18:00:00.000Z");
  });

  it("formats dates in other timezones", () => {
    expect(localDateKey(new Date("2026-12-17T02:00:00Z"), "America/Chicago")).toBe("2026-12-16");
  });
});

describe("work week", () => {
  it("defaults to Sunday–Thursday", () => {
    // Friday 18 Dec 2026 at noon in Dhaka.
    expect(isWorkDay(new Date("2026-12-18T06:00:00Z"))).toBe(false);
    // Sunday 20 Dec 2026.
    expect(isWorkDay(new Date("2026-12-20T06:00:00Z"))).toBe(true);
  });

  it("uses the Dhaka weekday, not UTC's", () => {
    // 19:00 UTC Thursday = 01:00 Friday in Dhaka: not a work day.
    expect(isWorkDay(new Date("2026-12-17T19:00:00Z"))).toBe(false);
  });

  it("accepts a custom work week", () => {
    expect(isWorkDay(new Date("2026-12-18T06:00:00Z"), [1, 2, 3, 4, 5])).toBe(true);
  });
});

describe("client local time", () => {
  it("shows the wall clock in the client's timezone", () => {
    expect(localTimeLabel("Europe/London", new Date("2026-12-17T09:30:00Z"))).toBe("09:30");
    expect(localTimeLabel("Asia/Dhaka", new Date("2026-12-17T09:30:00Z"))).toBe("15:30");
  });
});
