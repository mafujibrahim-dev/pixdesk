import { describe, expect, it } from "vitest";
import { formatMoney, minorToInput, parseToMinor } from "./money";

describe("parseToMinor", () => {
  it("parses without float rounding errors", () => {
    expect(parseToMinor("0.1", "USD") + parseToMinor("0.2", "USD")).toBe(30n);
    expect(parseToMinor("1,250.5", "GBP")).toBe(125050n);
    expect(parseToMinor("19.99", "EUR")).toBe(1999n);
    expect(parseToMinor("40000", "BDT")).toBe(4000000n);
    expect(parseToMinor("-5", "USD")).toBe(-500n);
  });

  it("rejects bad input and extra decimals", () => {
    expect(() => parseToMinor("abc", "USD")).toThrow();
    expect(() => parseToMinor("1.234", "USD")).toThrow();
    expect(() => parseToMinor("", "USD")).toThrow();
  });
});

describe("formatMoney", () => {
  it("shows the currency symbol, with ৳ for BDT", () => {
    expect(formatMoney(125050n, "USD")).toBe("$1,250.50");
    expect(formatMoney(65000n, "GBP")).toBe("£650.00");
    expect(formatMoney(45000n, "EUR")).toBe("€450.00");
    expect(formatMoney(4000000n, "BDT")).toBe("৳40,000.00");
    expect(formatMoney(-1999n, "USD")).toBe("-$19.99");
    expect(formatMoney(5n, "USD")).toBe("$0.05");
  });
});

describe("minorToInput", () => {
  it("round-trips with parseToMinor", () => {
    expect(minorToInput(125050n, "USD")).toBe("1250.50");
    expect(minorToInput("65000", "GBP")).toBe("650");
    expect(minorToInput(null, "USD")).toBe("");
    expect(parseToMinor(minorToInput(99n, "BDT"), "BDT")).toBe(99n);
  });
});
