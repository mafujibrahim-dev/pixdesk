"use server";

import { z } from "zod";
import { revealInput, vaultInput, type VaultInput } from "@/lib/validation/vault";
import { action } from "../core";
import { lockVault, reveal, saveVault } from "../vault";

export async function saveVaultAction(input: VaultInput) {
  return action(vaultInput, input, (v, ownerId) => saveVault(ownerId, v));
}

/** Read-only: no page refresh, so a revealed value isn't re-rendered anywhere. */
export async function revealVaultAction(input: z.input<typeof revealInput>) {
  return action(revealInput, input, (v, ownerId) => reveal(ownerId, v), { revalidate: false });
}

export async function lockVaultAction() {
  return action(z.object({}), {}, () => lockVault(), { revalidate: false });
}
