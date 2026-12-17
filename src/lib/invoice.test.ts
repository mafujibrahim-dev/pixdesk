import { describe, expect, it } from "vitest";
import { todayKey } from "./time";
import {
  displayStatus,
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
