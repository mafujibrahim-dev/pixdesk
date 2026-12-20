import { describe, expect, it } from "vitest";
import { likePattern, prefixPattern, snippet, trigramSimilarity } from "./search-text";

describe("search text", () => {
  it("takes the user's own % and _ literally", () => {
    expect(likePattern("50%_off")).toBe("%50\\%\\_off%");
    expect(prefixPattern("pix")).toBe("pix%");
  });

  it("cuts a note around the match", () => {
    const body = `${"a".repeat(100)} the logo files ${"b".repeat(100)}`;
    expect(snippet(body, "logo", 30)).toContain("logo");
  });
});

describe("trigramSimilarity (as pg_trgm)", () => {
  it("is 1 for the same words in any case, 0 for nothing in common", () => {
    expect(trigramSimilarity("Olivia Bennett", "olivia bennett")).toBe(1);
    expect(trigramSimilarity("Olivia", "xyz")).toBe(0);
    expect(trigramSimilarity("", "Olivia")).toBe(0);
  });

  it("matches pg_trgm's numbers for known pairs", () => {
    // Values from Postgres: select similarity(a, b).
    expect(trigramSimilarity("word", "two words")).toBeCloseTo(0.363636, 5);
    expect(trigramSimilarity("olivia benet", "olivia bennett")).toBeCloseTo(0.647059, 5);
    expect(trigramSimilarity("hannah lopes", "hannah lopez")).toBeCloseTo(0.733333, 5);
    expect(trigramSimilarity("marcus chen", "hannah lopez")).toBe(0);
  });

  it("finds a typo above the 0.3 bar the bot uses, and not an unrelated name", () => {
    expect(trigramSimilarity("Hannah Lopes", "hannah lopez")).toBeGreaterThan(0.3);
    expect(trigramSimilarity("Marcus Chen", "hannah lopez")).toBeLessThan(0.3);
  });
});
