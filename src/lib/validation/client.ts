import { z } from "zod";
import { STAGES } from "@/config/stages";
import { messages } from "@/lib/i18n";
import { parsePhone } from "@/lib/phone";
import { currency, optAmount, optDateTimeLocal, optText, optUrl, optUuid, reqText } from "./common";

const e = messages.errors;

export const clientInput = z
  .object({
    id: z.uuid().optional(),
    name: reqText(120),
    company: optText(160),
    website: optUrl,
    email: z.union([z.literal(""), z.email(e.email).max(254)]).default(""),
    phone: optText(40),
    /** Country chosen in the phone picker (used when the number has no +code). */
    phonePick: z.union([z.literal(""), z.string().length(2)]).default(""),
    country: z.union([z.literal(""), z.string().length(2)]).default(""),
    timezone: optText(64),
    leadSourceId: optUuid,
    stage: z.enum(STAGES).default("new_lead"),
    lostReason: optText(300),
    expectedValue: optAmount,
    expectedCurrency: currency.default("USD"),
    nextFollowUpAt: optDateTimeLocal,
    tags: optText(300),
    /** Set after the user saw the duplicate warning and chose "Save anyway". */
    confirmDuplicates: z.boolean().default(false),
  })
  .superRefine((v, ctx) => {
    if (v.stage === "lost" && !v.lostReason) {
      ctx.addIssue({
        code: "custom",
        path: ["lostReason"],
        message: messages.clients.lostReasonRequired,
      });
    }
    if (v.phone && !parsePhone(v.phone, v.phonePick || v.country)) {
      ctx.addIssue({ code: "custom", path: ["phone"], message: messages.clients.phoneInvalid });
    }
  });

export type ClientInput = z.input<typeof clientInput>;

/** "seo, shopify , ,Retainer" → ["seo", "shopify", "Retainer"] (deduped, case-insensitive). */
export function parseTags(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(",")) {
    const tag = raw.trim().slice(0, 40);
    if (tag && !seen.has(tag.toLowerCase())) {
      seen.add(tag.toLowerCase());
      out.push(tag);
    }
  }
  return out.slice(0, 20);
}

export const moveInput = z.object({
  id: z.uuid(),
  stage: z.enum(STAGES),
  lostReason: optText(300),
  /** Full order of the target column after the move. */
  orderedIds: z.array(z.uuid()).max(500).default([]),
});

export const bulkStageInput = z.object({
  ids: z.array(z.uuid()).min(1).max(500),
  stage: z.enum(STAGES),
  lostReason: optText(300),
});
