import { describe, expect, it } from "vitest";
import { activityLabel, changeSummary, truncate } from "./activity-summary";

describe("activity summaries", () => {
  it("uses the spec's 'Entity: Before → After' form", () => {
    expect(changeSummary("Brightpath Solar", "Proposal sent", "Won")).toBe(
      "Brightpath Solar: Proposal sent → Won",
    );
    expect(changeSummary("Lumen Studio", "Opportunity", "Lost", "Budget too low")).toBe(
      "Lumen Studio: Opportunity → Lost (Budget too low)",
    );
  });

  it("names clients and projects directly, other things by kind", () => {
    expect(activityLabel("client", "Harbour & Co")).toBe("Harbour & Co");
    expect(activityLabel("task", "QA purchase event")).toBe("Task “QA purchase event”");
  });

  it("shortens long text to one line", () => {
    expect(truncate("a\n\nb   c")).toBe("a b c");
    const long = truncate("x".repeat(100), 10);
    expect(long).toHaveLength(10);
    expect(long.endsWith("…")).toBe(true);
  });
});
