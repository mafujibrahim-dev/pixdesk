import { z } from "zod";
import { isRate, parsePercentBp } from "@/lib/fx";
import { messages } from "@/lib/i18n";
import { optAmount, optText, optUrl, optUuid, reqText } from "./common";

const e = messages.errors;
const m = messages.money;

/** "2.5" style percent, 0–100 with up to 2 decimals. */
export const percent = z
  .string()
  .trim()
  .default("0")
  .refine((v) => {
    try {
      parsePercentBp(v || "0");
      return true;
    } catch {
      return false;
    }
  }, m.percentInvalid);

/** "" or an exchange rate like 121.45. */
export const optRate = z
  .string()
  .trim()
  .default("")
  .refine((v) => !v || isRate(v), m.rateInvalid);

export const feeProfileInput = z.object({
  id: z.uuid().optional(),
  name: reqText(60),
  kind: z.enum(["platform", "withdrawal"]),
  percent,
  fixed: optAmount,
});
export type FeeProfileInput = z.input<typeof feeProfileInput>;

export const paymentProfileInput = z.object({
  id: z.uuid().optional(),
  name: reqText(60),
  instructions: reqText(1500),
});
export type PaymentProfileInput = z.input<typeof paymentProfileInput>;

export const toggleInput = z.object({ id: z.uuid(), active: z.boolean() });

export const businessInput = z.object({
  businessName: reqText(120),
  businessEmail: z.union([z.literal(""), z.email(e.email)]).default(""),
  businessWebsite: optUrl,
  businessAddress: optText(500),
  logoUrl: optUrl,
  taxId: optText(60),
  invoicePrefix: z
    .string()
    .trim()
    .regex(/^[A-Z0-9]{1,10}$/, m.prefixInvalid),
  invoiceDueDays: z.coerce.number().int().min(0).max(120),
  invoiceFooter: optText(500),
  defaultPaymentProfileId: optUuid,
});
export type BusinessInput = z.input<typeof businessInput>;
