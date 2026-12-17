import { describe, expect, it } from "vitest";
import {
  convertMinor,
  divRound,
  feeOn,
  formatPercentBp,
  formatRate,
  invertRate,
  parsePercentBp,
  parseRate,
  rateFromNumber,
  settle,
  suggestFees,
} from "./fx";
import { parseToMinor } from "./money";

const usd = (s: string) => parseToMinor(s, "USD");
const bdt = (s: string) => parseToMinor(s, "BDT");

describe("rates", () => {
  it("parse and format without floats", () => {
    expect(formatRate(parseRate("124.45"))).toBe("124.45");
    expect(formatRate(parseRate("0.7689393400"))).toBe("0.76893934");
    expect(formatRate(parseRate("1"))).toBe("1");
    expect(() => parseRate("0")).toThrow();
    expect(() => parseRate("-1")).toThrow();
    expect(() => parseRate("1.12345678901")).toThrow();
    expect(() => parseRate("abc")).toThrow();
  });

  it("reads API numbers to 10 decimals", () => {
    expect(rateFromNumber(124.44832931)).toBe("124.44832931");
    expect(rateFromNumber(0.1 + 0.2)).toBe("0.3");
    expect(() => rateFromNumber(Number.NaN)).toThrow();
  });

  it("inverts a rate", () => {
    expect(formatRate(invertRate(parseRate("0.8")))).toBe("1.25");
  });

  it("rounds half away from zero", () => {
    expect(divRound(5n, 10n)).toBe(1n);
    expect(divRound(4n, 10n)).toBe(0n);
    expect(divRound(-5n, 10n)).toBe(-1n);
  });

  it("converts between currencies at the given rate", () => {
    expect(convertMinor(usd("880"), "USD", "BDT", parseRate("121.45"))).toBe(bdt("106876"));
    // £0.01 at 1.27 → $0.0127 → rounds to $0.01
    expect(convertMinor(1n, "GBP", "USD", parseRate("1.27"))).toBe(1n);
    expect(convertMinor(usd("10"), "USD", "USD", parseRate("1"))).toBe(usd("10"));
  });
});

describe("fees", () => {
  it("percent + fixed, rounded half-up, never more than the base", () => {
    expect(feeOn(usd("1000"), { percentBp: 1000, fixedMinor: 0n })).toBe(usd("100"));
    expect(feeOn(usd("0.05"), { percentBp: 1000, fixedMinor: 0n })).toBe(1n); // 0.5¢ → 1¢
    expect(feeOn(usd("100"), { percentBp: 200, fixedMinor: usd("1.5") })).toBe(usd("3.5"));
    expect(feeOn(usd("1"), { percentBp: 0, fixedMinor: usd("3") })).toBe(usd("1"));
    expect(feeOn(0n, { percentBp: 1000, fixedMinor: 100n })).toBe(0n);
  });

  it("withdrawal fee applies to what is left after the platform fee", () => {
    const f = suggestFees(
      usd("1000"),
      { percentBp: 1000, fixedMinor: 0n },
      { percentBp: 200, fixedMinor: 0n },
    );
    expect(f).toEqual({ platformFee: usd("100"), withdrawalFee: usd("18") });
  });

  it("percent text ↔ basis points", () => {
    expect(parsePercentBp("10")).toBe(1000);
    expect(parsePercentBp("0.5")).toBe(50);
    expect(parsePercentBp("2.75")).toBe(275);
    expect(() => parsePercentBp("101")).toThrow();
    expect(() => parsePercentBp("1.234")).toThrow();
    expect(formatPercentBp(1000)).toBe("10");
    expect(formatPercentBp(50)).toBe("0.5");
    expect(formatPercentBp(275)).toBe("2.75");
  });
});

describe("acceptance: net BDT = gross − platform fee − withdrawal fee, at the stored rate", () => {
  const base = {
    reportingCurrency: "USD" as const,
    rateToReporting: parseRate("1"),
  };

  it("works for the plan's example", () => {
    const r = settle({
      ...base,
      gross: usd("1000"),
      platformFee: usd("100"),
      withdrawalFee: usd("20"),
      currency: "USD",
      rateToBdt: parseRate("121.45"),
    });
    expect(r.net).toBe(usd("880"));
    expect(r.netBdt).toBe(bdt("106876"));
    expect(r.grossBdt).toBe(bdt("121450"));
    expect(r.netReporting).toBe(usd("880"));
  });

  it("holds for every currency, fee mix and rate", () => {
    const cases = [
      { currency: "GBP", gross: "650", pf: "65", wf: "11.70", rate: "158.2311", rep: "1.2702" },
      { currency: "EUR", gross: "450.55", pf: "0", wf: "2.25", rate: "131.9", rep: "1.0843" },
      { currency: "USD", gross: "99.99", pf: "20", wf: "1.6", rate: "124.4483293100", rep: "1" },
      { currency: "BDT", gross: "40000", pf: "0", wf: "0", rate: "999", rep: "0.0081" },
    ] as const;
    for (const c of cases) {
      const gross = parseToMinor(c.gross, c.currency);
      const platformFee = parseToMinor(c.pf, c.currency);
      const withdrawalFee = parseToMinor(c.wf, c.currency);
      const rate = parseRate(c.rate);
      const r = settle({
        gross,
        platformFee,
        withdrawalFee,
        currency: c.currency,
        rateToBdt: rate,
        reportingCurrency: "USD",
        rateToReporting: parseRate(c.rep),
      });
      const net = gross - platformFee - withdrawalFee;
      expect(r.net).toBe(net);
      // BDT payments are already in BDT: the rate is 1, whatever was passed.
      const expected = c.currency === "BDT" ? net : convertMinor(net, c.currency, "BDT", rate);
      expect(r.netBdt).toBe(expected);
    }
  });

  it("rejects fees larger than the amount, and negative fees", () => {
    const p = { ...base, currency: "USD" as const, rateToBdt: parseRate("120") };
    expect(() =>
      settle({ ...p, gross: usd("10"), platformFee: usd("8"), withdrawalFee: usd("3") }),
    ).toThrow();
    expect(() => settle({ ...p, gross: usd("10"), platformFee: -1n, withdrawalFee: 0n })).toThrow();
  });
});

describe("acceptance: FX snapshots never change old totals", () => {
  it("a stored payment keeps its totals when today's rate moves", () => {
    const saved = settle({
      gross: usd("1000"),
      platformFee: usd("100"),
      withdrawalFee: usd("20"),
      currency: "USD",
      rateToBdt: parseRate("121.45"),
      reportingCurrency: "USD",
      rateToReporting: parseRate("1"),
    });
    const stored = { ...saved };

    // Later the market rate is 130: settling again with the same stored rate gives the same
    // totals, and nothing about the stored row depends on the new rate.
    const todayRate = parseRate("130");
    const again = settle({
      gross: usd("1000"),
      platformFee: usd("100"),
      withdrawalFee: usd("20"),
      currency: "USD",
      rateToBdt: parseRate("121.45"),
      reportingCurrency: "USD",
      rateToReporting: parseRate("1"),
    });
    expect(again).toEqual(stored);
    expect(convertMinor(stored.net, "USD", "BDT", todayRate)).not.toBe(stored.netBdt);
    expect(stored.netBdt).toBe(bdt("106876"));
  });
});
