import { describe, expect, it } from "vitest";
import { progressPercent } from "./progress";

describe("progressPercent", () => {
  it("counts tasks and checklist items together", () => {
    expect(progressPercent({ tasksDone: 1, tasksTotal: 4, itemsDone: 2, itemsTotal: 3 })).toBe(43);
  });
  it("is 0 with nothing to do and 100 when all done", () => {
    expect(progressPercent({ tasksDone: 0, tasksTotal: 0, itemsDone: 0, itemsTotal: 0 })).toBe(0);
    expect(progressPercent({ tasksDone: 2, tasksTotal: 2, itemsDone: 1, itemsTotal: 1 })).toBe(100);
  });
});
