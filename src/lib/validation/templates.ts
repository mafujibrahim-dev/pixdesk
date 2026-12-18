import { z } from "zod";
import { PRIORITIES } from "@/config/stages";
import { messages } from "@/lib/i18n";
import { currency, optAmount, optText, reqText } from "./common";

export const templateTaskInput = z.object({
  title: reqText(200),
  priority: z.enum(PRIORITIES).default("medium"),
  /** Work days after the project's start date (0 = the start day). */
  dueAfterDays: z.coerce.number().int().min(0).max(365).default(0),
});

export const templateInput = z.object({
  id: z.uuid().optional(),
  name: reqText(120),
  serviceType: optText(80),
  pricingType: z.enum(["fixed", "hourly", "retainer"]).default("fixed"),
  value: optAmount,
  hourlyRate: optAmount,
  currency: currency.default("USD"),
  revisionsIncluded: z.coerce.number().int().min(0).max(99).default(0),
  extraRevisionPrice: optAmount,
  description: optText(4000),
  tasks: z.array(templateTaskInput).max(60, messages.templates.tooMany).default([]),
  checklist: z.array(reqText(300)).max(60, messages.templates.tooMany).default([]),
});
export type TemplateInput = z.input<typeof templateInput>;

/** Stored shape of the jsonb columns (checked again when read). */
export const storedTasks = z.array(templateTaskInput).catch([]);
export const storedChecklist = z.array(z.string()).catch([]);
