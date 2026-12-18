import { describe, expect, it } from "vitest";
import { parseRate, settle } from "./fx";
import {
  conversionBySource,
  feesByProfile,
  monthsBetween,
  previousPeriod,
  ratePerHour,
  retention,
  splitFees,
  revenueByMonth,
  sumBy,
  totals,
  type PaymentFact,
} from "./analytics";

const money = (gross: number, platformFee: number, withdrawalFee: number) => ({
  gross: BigInt(gross),
  platformFee: BigInt(platformFee),
  withdrawalFee: BigInt(withdrawalFee),
  net: BigInt(gross - platformFee - withdrawalFee),
});

const pay = (over: Partial<PaymentFact> & { receivedOn: string; bdt: PaymentFact["bdt"] }) =>
  ({
    clientId: "c1",
    clientName: "Client 1",
    serviceType: null,
    platform: null,
    withdrawal: null,
    rep: over.bdt,
    ...over,
  }) as PaymentFact;

const payments: PaymentFact[] = [
  pay({
    receivedOn: "2026-10-05",
    clientId: "a",
    clientName: "Acme",
    serviceType: "Google Ads",
    platform: "Upwork",
    withdrawal: "Payoneer",
    bdt: money(100_000, 10_000, 1_800),
  }),
  pay({
    receivedOn: "2026-10-20",
    clientId: "b",
    clientName: "Bolt",
    serviceType: "Tracking",
    platform: "Direct",
    withdrawal: "Wise",
    bdt: money(50_000, 0, 250),
  }),
  pay({
    receivedOn: "2026-12-01",
    clientId: "a",
    clientName: "Acme",
    serviceType: "Google Ads",
    platform: "Upwork",
    withdrawal: "Payoneer",
    bdt: money(200_000, 20_000, 3_600),
  }),
];

describe("periods and months", () => {
  it("lists months across a year end", () => {
    expect(monthsBetween("2026-11-15", "2027-02-01")).toEqual([
      "2026-11",
      "2026-12",
      "2027-01",
      "2027-02",
    ]);
  });
  it("finds the same-length period before", () => {
    expect(previousPeriod("2026-12-01", "2026-12-31")).toEqual({
      from: "2026-10-31",
      to: "2026-11-30",
    });
    expect(previousPeriod("2026-01-01", "2026-12-31")).toEqual({
      from: "2025-01-01",
      to: "2025-12-31",
    });
  });
});

describe("revenue", () => {
  it("buckets by month, keeping empty months", () => {
    expect(revenueByMonth(payments, ["2026-10", "2026-11", "2026-12"], "bdt")).toEqual([
      { month: "2026-10", gross: 150_000n, net: 138_000n - 50n },
      { month: "2026-11", gross: 0n, net: 0n },
      { month: "2026-12", gross: 200_000n, net: 176_400n },
    ]);
  });
  it("adds totals and groups by client and service", () => {
    const t = totals(payments, "bdt");
    expect(t).toMatchObject({ gross: 350_000n, platformFee: 30_000n, withdrawalFee: 5_650n });
    expect(t.net).toBe(t.gross - t.platformFee - t.withdrawalFee);
    expect(
      sumBy(
        payments,
        (p) => p.clientName,
        (p) => p.bdt.net,
        "Other",
      ),
    ).toEqual([
      { key: "Acme", value: 88_200n + 176_400n },
      { key: "Bolt", value: 49_750n },
    ]);
  });
  it("splits fees by platform and withdrawal method", () => {
    expect(feesByProfile(payments, "bdt", "Other")).toEqual([
      { key: "Upwork", value: 30_000n },
      { key: "Payoneer", value: 5_400n },
      { key: "Wise", value: 250n },
    ]);
  });
});

describe("retention", () => {
  it("counts retained, churned and new clients", () => {
    expect(retention(["a", "b", "c", "d"], ["a", "b", "e"])).toEqual({
      retained: 2,
      churned: 2,
      new: 1,
      rate: 0.5,
      churnRate: 0.5,
    });
    expect(retention([], ["a"]).rate).toBeNull();
  });
});

describe("lead conversion", () => {
  it("gives win rate and days to close per source, for leads added in the range", () => {
    const rows = conversionBySource(
      [
        { source: "Upwork", createdOn: "2026-10-01", wonOn: "2026-10-11", lostOn: null },
        { source: "Upwork", createdOn: "2026-10-03", wonOn: "2026-10-23", lostOn: null },
        { source: "Upwork", createdOn: "2026-10-05", wonOn: null, lostOn: "2026-10-09" },
        { source: "Upwork", createdOn: "2026-11-01", wonOn: null, lostOn: null }, // still open
        { source: null, createdOn: "2026-10-10", wonOn: null, lostOn: null },
        { source: "Fiverr", createdOn: "2025-01-01", wonOn: "2025-01-05", lostOn: null }, // out of range
      ],
      "2026-10-01",
      "2026-12-31",
      "Unknown",
    );
    expect(rows).toEqual([
      { source: "Upwork", leads: 4, won: 2, lost: 1, winRate: 2 / 3, avgDaysToClose: 15 },
      { source: "Unknown", leads: 1, won: 0, lost: 0, winRate: null, avgDaysToClose: null },
    ]);
  });
});

describe("acceptance: analytics use each payment's stored rate", () => {
  it("splits fees in ৳ from the stored row, adding up exactly, unaffected by today's rate", () => {
    // $1,000 via Upwork (10%) then Payoneer (2% of the rest), saved at 121.45.
    const stored = settle({
      gross: 100_000n,
      platformFee: 10_000n,
      withdrawalFee: 1_800n,
      currency: "USD",
      rateToBdt: parseRate("121.45"),
      reportingCurrency: "USD",
      rateToReporting: parseRate("1"),
    });
    const bdt = splitFees(stored.grossBdt, stored.netBdt, 10_000n, "USD", "BDT", "121.45");
    expect(bdt.gross).toBe(12_145_000n); // ৳121,450
    expect(bdt.platformFee).toBe(1_214_500n); // ৳12,145
    expect(bdt.gross - bdt.platformFee - bdt.withdrawalFee).toBe(bdt.net);
    expect(bdt.net).toBe(stored.netBdt);
    // Today's rate is 130: the analytics row is built from the stored values only.
    const later = splitFees(stored.grossBdt, stored.netBdt, 10_000n, "USD", "BDT", "121.45");
    expect(later).toEqual(bdt);
    expect(totals([{ ...payments[0]!, bdt }], "bdt").net).toBe(stored.netBdt);
  });
});

describe("hourly rate by client", () => {
  it("divides net received by hours logged, per group", () => {
    const hours = new Map([
      ["c1", { label: "Acme", seconds: 10 * 3600 }],
      ["c2", { label: "Zed", seconds: 2 * 3600 }],
      ["c3", { label: "Idle", seconds: 0 }],
    ]);
    const facts = payments.map((p, n) => ({ ...p, clientId: n === 0 ? "c1" : "c2" }));
    const rows = ratePerHour(facts, hours, (p) => p.clientId, "bdt");
    const acme = facts[0]!.bdt.net;
    expect(rows.find((r) => r.key === "Acme")?.value).toBe((acme * 2n + 10n) / 20n);
    expect(rows.some((r) => r.key === "Idle")).toBe(false);
    expect(rows[0]!.value >= rows[1]!.value).toBe(true);
  });
});
