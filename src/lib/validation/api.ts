import { z } from "zod";
import { PRIORITIES, STAGES, TASK_STATUSES } from "@/config/stages";
import { currency } from "./common";

/**
 * REST API request bodies. Unknown fields are rejected (catches typos in n8n). These only check
 * shape; the app's own form schemas then check the values, exactly as when you type them in.
 */

const text = (max: number) => z.string().trim().max(max);
/** Amounts as decimal text ("500.00"); plain JSON numbers are accepted too. */
const amount = z.union([z.string().trim().max(20), z.number()]).transform((v) => String(v));
const day = z.string().trim().max(10);
const instant = z.string().trim().max(40);

export const apiClientCreate = z.strictObject({
  name: text(120).min(1),
  company: text(160).nullish(),
  website: text(500).nullish(),
  email: text(254).nullish(),
  phone: text(40).nullish(),
  country: z.string().trim().length(2).nullish(),
  timezone: text(64).nullish(),
  leadSourceId: z.uuid().nullish(),
  /** Lead source by name ("Upwork"), as an alternative to leadSourceId. */
  leadSource: text(60).nullish(),
  stage: z.enum(STAGES).optional(),
  lostReason: text(300).nullish(),
  expectedValue: z.strictObject({ amount, currency }).nullish(),
  nextFollowUpAt: instant.nullish(),
  tags: z.array(text(40)).max(20).optional(),
  /** Save even when a client with the same email, phone or company exists. */
  allowDuplicate: z.boolean().optional(),
});
export const apiClientPatch = apiClientCreate.partial();
export type ApiClientCreate = z.output<typeof apiClientCreate>;
export type ApiClientPatch = z.output<typeof apiClientPatch>;

export const apiProjectCreate = z.strictObject({
  clientId: z.uuid(),
  title: text(160).min(1),
  serviceType: text(80).nullish(),
  pricingType: z.enum(["fixed", "hourly", "retainer"]).optional(),
  currency: currency.optional(),
  value: amount.nullish(),
  hourlyRate: amount.nullish(),
  extraRevisionPrice: amount.nullish(),
  statusId: z.uuid().nullish(),
  /** Status by name ("In progress"), as an alternative to statusId. */
  status: text(60).nullish(),
  startDate: day.nullish(),
  deadline: day.nullish(),
  paymentDueDate: day.nullish(),
  revisionsIncluded: z.number().int().min(0).max(99).optional(),
  description: text(4000).nullish(),
  sourcePlatform: text(60).nullish(),
  /** New projects only: copy a template's tasks and checklist. */
  templateId: z.uuid().optional(),
});
export const apiProjectPatch = apiProjectCreate.omit({ templateId: true }).partial();
export type ApiProjectCreate = z.output<typeof apiProjectCreate>;
export type ApiProjectPatch = z.output<typeof apiProjectPatch>;

export const apiTaskCreate = z.strictObject({
  title: text(200).min(1),
  /** null or missing: a personal task. */
  projectId: z.uuid().nullish(),
  priority: z.enum(PRIORITIES).optional(),
  status: z.enum(TASK_STATUSES).optional(),
  /** ISO instant, "YYYY-MM-DDTHH:mm" (Dhaka) or "YYYY-MM-DD" (17:00 Dhaka). */
  dueAt: instant.nullish(),
  repeat: z.enum(["none", "daily", "weekly", "monthly"]).optional(),
  /** Pin to today's My Day. */
  myDay: z.boolean().optional(),
});
export const apiTaskPatch = apiTaskCreate.partial();
export type ApiTaskCreate = z.output<typeof apiTaskCreate>;
export type ApiTaskPatch = z.output<typeof apiTaskPatch>;

export const apiPaymentCreate = z.strictObject({
  /** Optional when invoiceId or projectId is given (taken from them). */
  clientId: z.uuid().optional(),
  projectId: z.uuid().nullish(),
  invoiceId: z.uuid().nullish(),
  /** Default: today (Dhaka). */
  receivedOn: day.optional(),
  /** Default: the invoice's or project's currency. */
  currency: currency.optional(),
  gross: amount,
  /** Default: the project's source platform (or the client's lead source), else Direct. */
  platformFeeProfileId: z.uuid().nullish(),
  /** Default: your first active withdrawal profile. */
  withdrawalFeeProfileId: z.uuid().nullish(),
  /** Fee amounts; default: worked out from the fee profiles. */
  platformFee: amount.optional(),
  withdrawalFee: amount.optional(),
  /** Your own rate (e.g. the one Payoneer gave you); default: that day's rate. */
  rateToBdt: amount.optional(),
  rateToReporting: amount.optional(),
  method: text(60).nullish(),
  note: text(1000).nullish(),
});
export type ApiPaymentCreate = z.output<typeof apiPaymentCreate>;

export const apiInvoiceCreate = z.strictObject({
  clientId: z.uuid(),
  currency,
  /** Default: today. */
  issueDate: day.optional(),
  /** Default: issue date + your invoice due days (Settings → Business). */
  dueDate: day.optional(),
  items: z
    .array(
      z.strictObject({
        description: text(300).min(1),
        qty: amount.optional(),
        unitPrice: amount,
        projectId: z.uuid().nullish(),
      }),
    )
    .min(1)
    .max(50),
  taxPercent: amount.optional(),
  taxLabel: text(40).nullish(),
  /** Default: your default payment instructions. */
  paymentProfileId: z.uuid().nullish(),
  notes: text(2000).nullish(),
});
export type ApiInvoiceCreate = z.output<typeof apiInvoiceCreate>;
