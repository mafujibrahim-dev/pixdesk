/** Paid-status rules for invoices and projects. Pure, so they're unit-tested. */

export type InvoiceStatus = "draft" | "sent" | "partially_paid" | "paid" | "void";
export type PaymentStatus = "not_applicable" | "unpaid" | "partially_paid" | "paid";

/** Pure rule: what an invoice's status should be, given what has been paid against it. */
export function nextInvoiceStatus(
  current: InvoiceStatus,
  total: bigint,
  paid: bigint,
): InvoiceStatus {
  if (current === "void") return "void";
  if (paid > 0n && paid >= total) return "paid";
  if (paid > 0n) return "partially_paid";
  // Nothing paid (any more): a paid or part-paid invoice goes back to "sent"; drafts stay drafts.
  return current === "draft" ? "draft" : "sent";
}

/** Pure rule: a project's payment status from what was received in its own currency. */
export function nextProjectPaymentStatus(
  current: PaymentStatus,
  value: bigint | null,
  received: bigint,
): PaymentStatus {
  if (current === "not_applicable") return current;
  if (received <= 0n) return "unpaid";
  if (value === null || value <= 0n || received >= value) return "paid";
  return "partially_paid";
}
