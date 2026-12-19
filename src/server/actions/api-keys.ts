"use server";

import { z } from "zod";
import { API_SCOPES } from "@/lib/api-keys";
import { reqText } from "@/lib/validation/common";
import { createApiKey, removeApiKey, revokeApiKey } from "../api-keys";
import { action } from "../core";

const createInput = z.object({
  name: reqText(60),
  scopes: z.array(z.enum(API_SCOPES as [string, ...string[]])).max(20),
  expiresInDays: z.union([z.null(), z.literal(30), z.literal(90), z.literal(365)]),
});

/** Returns the key in full, once. It is never revalidated into a page or logged. */
export async function createApiKeyAction(input: z.input<typeof createInput>) {
  return action(createInput, input, (v, ownerId) => createApiKey(ownerId, v));
}

export async function revokeApiKeyAction(id: string) {
  return action(z.uuid(), id, (v, ownerId) => revokeApiKey(ownerId, v));
}

export async function removeApiKeyAction(id: string) {
  return action(z.uuid(), id, (v, ownerId) => removeApiKey(ownerId, v));
}
