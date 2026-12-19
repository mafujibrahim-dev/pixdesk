import { describe, expect, it } from "vitest";
import {
  apiMoney,
  decodeCursor,
  encodeCursor,
  pageLimit,
  paginate,
  parseApiDay,
  parseApiInstant,
} from "./api-format";

describe("API money", () => {
  it("writes decimal text with the currency's decimals", () => {
    expect(apiMoney(50000n, "USD")).toEqual({ amount: "500.00", currency: "USD" });
    expect(apiMoney("125050", "BDT")).toEqual({ amount: "1250.50", currency: "BDT" });
    expect(apiMoney(-5n, "EUR")).toEqual({ amount: "-0.05", currency: "EUR" });
    expect(apiMoney(0n, "GBP")).toEqual({ amount: "0.00", currency: "GBP" });
    expect(apiMoney(null, "USD")).toBeNull();
  });
});

describe("API dates", () => {
  it("reads instants with an offset exactly", () => {
    expect(parseApiInstant("2026-12-20T09:30:00Z")?.toISOString()).toBe("2026-12-20T09:30:00.000Z");
    expect(parseApiInstant("2026-12-20T09:30:00+06:00")?.toISOString()).toBe(
      "2026-12-20T03:30:00.000Z",
    );
  });

  it("reads times without an offset as Dhaka time", () => {
    expect(parseApiInstant("2026-12-20T09:30")?.toISOString()).toBe("2026-12-20T03:30:00.000Z");
    // Just after Dhaka midnight is still the previous UTC day.
    expect(parseApiInstant("2026-12-21T00:15")?.toISOString()).toBe("2026-12-20T18:15:00.000Z");
  });

  it("reads a bare day as 17:00 Dhaka, or the time given", () => {
    expect(parseApiInstant("2026-12-20")?.toISOString()).toBe("2026-12-20T11:00:00.000Z");
    expect(parseApiInstant("2026-12-20", "10:00")?.toISOString()).toBe("2026-12-20T04:00:00.000Z");
  });

  it("rejects nonsense and impossible dates", () => {
    for (const bad of [
      "tomorrow",
      "2026-02-30",
      "2026-13-01",
      "2026-12-20T25:00",
      "",
      "20/12/2026",
    ])
      expect(parseApiInstant(bad)).toBeNull();
    expect(parseApiDay("2028-02-29")).toBe("2028-02-29");
    expect(parseApiDay("2026-02-29")).toBeNull();
    expect(parseApiDay("2026-1-5")).toBeNull();
  });
});

describe("API pages", () => {
  it("round-trips cursors and rejects bad ones", () => {
    expect(decodeCursor(encodeCursor(150))).toBe(150);
    expect(decodeCursor(null)).toBe(0);
    expect(decodeCursor("not-a-cursor")).toBeNull();
    expect(decodeCursor(Buffer.from('{"o":-1}').toString("base64url"))).toBeNull();
  });

  it("checks the limit", () => {
    expect(pageLimit(null)).toBe(50);
    expect(pageLimit("100")).toBe(100);
    expect(pageLimit("101")).toBeNull();
    expect(pageLimit("0")).toBeNull();
    expect(pageLimit("2.5")).toBeNull();
  });

  it("pages through items", () => {
    const items = Array.from({ length: 5 }, (_, i) => i);
    const first = paginate(items, 0, 2);
    expect(first.data).toEqual([0, 1]);
    const second = paginate(items, decodeCursor(first.nextCursor)!, 2);
    expect(second.data).toEqual([2, 3]);
    const last = paginate(items, decodeCursor(second.nextCursor)!, 2);
    expect(last).toEqual({ data: [4], nextCursor: null, total: 5 });
  });
});
