import { describe, expect, it } from "vitest";
import { revisionSlots, revisionStatus } from "./revisions";

const r = (id: string, day: string, counts = true, at = "2026-12-01T00:00:00Z") => ({
  id,
  requestedOn: day,
  createdAt: at,
  countsAgainstIncluded: counts,
});

describe("acceptance: revisions count correctly", () => {
  it("numbers counting revisions by request date and marks the extras", () => {
    const slots = revisionSlots(
      [
        r("c", "2026-12-10"),
        r("a", "2026-12-01"),
        r("free", "2026-12-02", false),
        r("b", "2026-12-05"),
      ],
      2,
    );
    expect(slots).toEqual([
      { id: "a", n: 1, extra: false },
      { id: "free", n: null, extra: false },
      { id: "b", n: 2, extra: false },
      { id: "c", n: 3, extra: true },
    ]);
  });

  it("breaks same-day ties by when they were logged", () => {
    const slots = revisionSlots(
      [
        r("late", "2026-12-01", true, "2026-12-01T10:00:00Z"),
        r("early", "2026-12-01", true, "2026-12-01T09:00:00Z"),
      ],
      1,
    );
    expect(slots.map((s) => [s.id, s.extra])).toEqual([
      ["early", false],
      ["late", true],
    ]);
  });

  it("with none included, every counting revision is extra", () => {
    expect(revisionSlots([r("a", "2026-12-01")], 0)[0]!.extra).toBe(true);
  });

  it("warns on the last included revision", () => {
    expect(revisionStatus(2, 3)).toMatchObject({ left: 1, lastOne: true, over: false });
    expect(revisionStatus(3, 3)).toMatchObject({ left: 0, lastOne: false, atLimit: true });
    expect(revisionStatus(4, 3)).toMatchObject({ over: true });
    expect(revisionStatus(0, 0).lastOne).toBe(false);
  });
});
