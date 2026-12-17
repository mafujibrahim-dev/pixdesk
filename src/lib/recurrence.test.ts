import { describe, expect, it } from "vitest";
import { formatRule, nextOccurrence, parseRule } from "./recurrence";

// Dhaka is UTC+6 with no DST. 2026-12-17 is a Thursday.
const dhaka = (iso: string) => new Date(`${iso}+06:00`);

describe("recurrence", () => {
  it("parses and formats rules", () => {
    const r = parseRule("FREQ=WEEKLY;BYDAY=SU,TH");
    expect(r).toEqual({ freq: "WEEKLY", interval: 1, byDay: [0, 4], byMonthDay: null });
    expect(formatRule(r!)).toBe("FREQ=WEEKLY;BYDAY=SU,TH");
    expect(parseRule("FREQ=YEARLY")).toBeNull();
  });

  it("daily keeps the time of day", () => {
    expect(nextOccurrence(dhaka("2026-12-17T15:00:00"), "FREQ=DAILY")).toEqual(
      dhaka("2026-12-18T15:00:00"),
    );
  });

  it("weekly on Sunday from a Thursday goes to the coming Sunday", () => {
    expect(nextOccurrence(dhaka("2026-12-17T15:00:00"), "FREQ=WEEKLY;BYDAY=SU")).toEqual(
      dhaka("2026-12-20T15:00:00"),
    );
  });

  it("weekly with several days picks the next one; interval skips weeks on wrap", () => {
    expect(nextOccurrence(dhaka("2026-12-20T09:00:00"), "FREQ=WEEKLY;BYDAY=SU,TH")).toEqual(
      dhaka("2026-12-24T09:00:00"),
    );
    expect(nextOccurrence(dhaka("2026-12-17T09:00:00"), "FREQ=WEEKLY;INTERVAL=2;BYDAY=TH")).toEqual(
      dhaka("2026-12-31T09:00:00"),
    );
  });

  it("monthly clamps to short months", () => {
    expect(nextOccurrence(dhaka("2027-01-31T10:00:00"), "FREQ=MONTHLY")).toEqual(
      dhaka("2027-02-28T10:00:00"),
    );
  });

  it("is computed in Dhaka time even near UTC midnight", () => {
    // 02:00 Dhaka on Sunday = 20:00 UTC Saturday.
    expect(nextOccurrence(dhaka("2026-12-20T02:00:00"), "FREQ=WEEKLY;BYDAY=SU")).toEqual(
      dhaka("2026-12-27T02:00:00"),
    );
  });
});
