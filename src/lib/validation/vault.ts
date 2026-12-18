import { z } from "zod";
import { messages } from "@/lib/i18n";
import { optDate, optText, optUuid } from "./common";

export const VAULT_PLATFORMS = [
  "gtm",
  "ga4",
  "google_ads",
  "meta_bm",
  "shopify",
  "stape",
  "hosting",
  "other",
] as const;
export type VaultPlatform = (typeof VAULT_PLATFORMS)[number];

export const vaultInput = z
  .object({
    id: optUuid,
    clientId: z.uuid(),
    platform: z.enum(VAULT_PLATFORMS),
    accountRef: optText(200),
    accessLevel: optText(80),
    grantedOn: optDate,
    revokedOn: optDate,
    secretLabel: optText(60),
    /** Empty on edit keeps the saved secret (it is never sent back to the browser). */
    secret: z.string().max(4000, messages.errors.tooLong).default(""),
    clearSecret: z.boolean().default(false),
    notes: z.string().max(4000, messages.errors.tooLong).default(""),
    clearNotes: z.boolean().default(false),
  })
  .refine((v) => !v.grantedOn || !v.revokedOn || v.revokedOn >= v.grantedOn, {
    path: ["revokedOn"],
    message: messages.vault.revokedBefore,
  });
export type VaultInput = z.input<typeof vaultInput>;

export const revealInput = z.object({
  id: z.uuid(),
  field: z.enum(["secret", "notes"]),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/)
    .optional(),
});
