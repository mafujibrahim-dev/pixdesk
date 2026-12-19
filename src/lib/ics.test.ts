import { describe, expect, it } from "vitest";
import { buildIcs, icsEscape, icsFold } from "./ics";

describe("calendar feed (iCalendar)", () => {
  const now = new Date("2026-12-19T08:00:00Z");

  it("writes all-day and timed items in UTC with CRLF", () => {
    const ics = buildIcs(
      "PixDesk",
      [
        { uid: "deadline-1@pixdesk", start: { day: "2026-12-31" }, summary: "Deadline: GA4, GTM" },
        {
          uid: "task-2@pixdesk",
          start: { at: new Date("2026-12-20T11:00:00Z"), minutes: 30 },
          summary: "Task: Send audit",
          description: "Line one\nLine two; done",
          url: "https://app.example.com/projects/2",
        },
      ],
      now,
    );
    expect(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101");
    expect(ics).toContain("SUMMARY:Deadline: GA4\\, GTM");
    expect(ics).toContain("DTSTART:20261220T110000Z\r\nDTEND:20261220T113000Z");
    expect(ics).toContain("DESCRIPTION:Line one\\nLine two\\; done");
    expect(ics).toContain("DTSTAMP:20261219T080000Z");
    expect(ics.split("BEGIN:VEVENT")).toHaveLength(3);
    expect(ics).not.toMatch(/[^\r]\n/);
  });

  it("escapes and folds long lines by bytes, never splitting a character", () => {
    expect(icsEscape("a\\b;c,d")).toBe("a\\\\b\\;c\\,d");
    const long = `SUMMARY:${"৳".repeat(40)}`; // 3 bytes each
    const folded = icsFold(long);
    for (const line of folded.split("\r\n"))
      expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
    expect(folded.split("\r\n ").join("")).toBe(long);
    expect(icsFold("SHORT:x")).toBe("SHORT:x");
  });
});
