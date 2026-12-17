import { describe, expect, it } from "vitest";
import { nextInvoiceStatus, nextProjectPaymentStatus } from "./payment-status";

describe("invoice status from payments", () => {
  it("follows what has been paid", () => {
    expect(nextInvoiceStatus("sent", 10000n, 0n)).toBe("sent");
    expect(nextInvoiceStatus("sent", 10000n, 4000n)).toBe("partially_paid");
    expect(nextInvoiceStatus("partially_paid", 10000n, 10000n)).toBe("paid");
    expect(nextInvoiceStatus("sent", 10000n, 12000n)).toBe("paid");
  });

  it("goes back when a payment is removed", () => {
    expect(nextInvoiceStatus("paid", 10000n, 4000n)).toBe("partially_paid");
    expect(nextInvoiceStatus("paid", 10000n, 0n)).toBe("sent");
  });

  it("keeps drafts and void invoices as they are", () => {
    expect(nextInvoiceStatus("draft", 10000n, 0n)).toBe("draft");
    expect(nextInvoiceStatus("draft", 10000n, 10000n)).toBe("paid");
    expect(nextInvoiceStatus("void", 10000n, 10000n)).toBe("void");
  });
});

describe("project payment status from payments", () => {
  it("compares received with the project value", () => {
    expect(nextProjectPaymentStatus("unpaid", 50000n, 0n)).toBe("unpaid");
    expect(nextProjectPaymentStatus("unpaid", 50000n, 20000n)).toBe("partially_paid");
    expect(nextProjectPaymentStatus("partially_paid", 50000n, 50000n)).toBe("paid");
    expect(nextProjectPaymentStatus("paid", 50000n, 0n)).toBe("unpaid");
  });

  it("counts any payment as paid when the project has no value", () => {
    expect(nextProjectPaymentStatus("unpaid", null, 100n)).toBe("paid");
  });

  it("leaves not-applicable projects alone", () => {
    expect(nextProjectPaymentStatus("not_applicable", 50000n, 50000n)).toBe("not_applicable");
  });
});
