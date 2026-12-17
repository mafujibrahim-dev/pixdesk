import { describe, expect, it } from "vitest";
import { todayKey } from "./time";
import {
  displayStatus,
  highestSeq,
  receivables,
  formatQty,
  invoiceNumber,
  invoiceTotals,
  isOverdue,
  lineAmount,
  parseQty,
} from "./invoice";

describe("quantities", () => {
  it("parses and formats thousandths", () => {
    expect(parseQty("1")).toBe(1000);
    expect(parseQty("1.5")).toBe(1500);
    expect(parseQty("0.125")).toBe(125);
    expect(formatQty(1500)).toBe("1.5");
    expect(formatQty(2000)).toBe("2");
    expect(() => parseQty("0")).toThrow();
    expect(() => parseQty("1.2345")).toThrow();
    expect(() => parseQty("-1")).toThrow();
  });
});

describe("invoice totals", () => {
  it("multiplies quantity by unit price and rounds half up", () => {
    expect(lineAmount(1500, 4000n)).toBe(6000n); // 1.5 × $40.00
    expect(lineAmount(333, 100n)).toBe(33n); // 0.333 × $1.00 = 33.3¢
    expect(lineAmount(335, 100n)).toBe(34n); // 33.5¢ → 34¢
  });

  it("adds tax on the subtotal", () => {
    const t = invoiceTotals(
      [
        { qtyMilli: 1000, unitMinor: 120000n },
        { qtyMilli: 2500, unitMinor: 4000n },
      ],
      1500,
    );
    expect(t).toEqual({ subtotal: 130000n, tax: 19500n, total: 149500n });
  });

  it("has no tax at 0%", () => {
    expect(invoiceTotals([{ qtyMilli: 1000, unitMinor: 99999n }], 0)).toEqual({
      subtotal: 99999n,
      tax: 0n,
      total: 99999n,
    });
  });
});

describe("invoice numbers", () => {
  it("restart per year and pad to three digits", () => {
    expect(invoiceNumber("PIX", 2027, 1)).toBe("PIX-2027-001");
    expect(invoiceNumber("PIX", 2027, 42)).toBe("PIX-2027-042");
    expect(invoiceNumber("PIX", 2028, 1000)).toBe("PIX-2028-1000");
  });
});

describe("overdue", () => {
  it("only counts open invoices due before today", () => {
    expect(isOverdue("sent", "2026-12-17", "2026-12-18")).toBe(true);
    expect(isOverdue("partially_paid", "2026-12-17", "2026-12-18")).toBe(true);
    expect(isOverdue("sent", "2026-12-18", "2026-12-18")).toBe(false);
    expect(isOverdue("paid", "2026-12-01", "2026-12-18")).toBe(false);
    expect(isOverdue("draft", "2026-12-01", "2026-12-18")).toBe(false);
    expect(displayStatus("sent", "2026-12-01", "2026-12-18")).toBe("overdue");
  });

  it("uses the Dhaka day around midnight", () => {
    // 18:30 UTC on the 17th is 00:30 on the 18th in Dhaka: an invoice due on the 17th is overdue.
    const today = todayKey(new Date("2026-12-17T18:30:00Z"));
    expect(today).toBe("2026-12-18");
    expect(isOverdue("sent", "2026-12-17", today)).toBe(true);
    // 17:59 UTC is still the 17th in Dhaka: not overdue yet.
    expect(isOverdue("sent", "2026-12-17", todayKey(new Date("2026-12-17T17:59:00Z")))).toBe(false);
  });
});

describe("receivables", () => {
  const row = (status: string, dueDate: string, currency: string, total: string, paid = "0") => ({
    status,
    dueDate,
    currency,
    total,
    paid,
  });
  it("adds what's left on open invoices per currency and counts overdue ones", () => {
    const r = receivables(
      [
        row("sent", "2026-12-01", "USD", "50000"), // overdue
        row("partially_paid", "2027-01-01", "USD", "90000", "40000"),
        row("sent", "2027-01-01", "BDT", "3000000"),
        row("draft", "2026-01-01", "USD", "99999"), // drafts are not owed yet
        row("paid", "2026-01-01", "USD", "10000", "10000"),
        row("void", "2026-01-01", "GBP", "10000"),
      ],
      "2026-12-18",
    );
    expect(r.byCurrency).toEqual([
      { currency: "USD", minor: 100000n },
      { currency: "BDT", minor: 3000000n },
    ]);
    expect(r.overdue).toBe(1);
    expect(r.open).toBe(3);
  });
});

describe("releasing invoice numbers", () => {
  it("finds the highest number still in use for a prefix and year", () => {
    const nums = ["PIX-2026-001", "PIX-2026-003", "PIX-2027-001", "DEMO-2026-009", "PIX-2026-1000"];
    expect(highestSeq(nums, "PIX", 2026)).toBe(1000);
    expect(highestSeq(nums.slice(0, 3), "PIX", 2026)).toBe(3);
    expect(highestSeq(nums, "PIX", 2025)).toBe(0);
  });
});
