"use server";

import { z } from "zod";
import { requireOwner } from "@/lib/auth/session";
import { reqText } from "@/lib/validation/common";
import { action } from "../core";
import {
  changePassword,
  confirmAddFactor,
  removeFactor,
  renameFactor,
  signOutOthers,
  startAddFactor,
} from "../security";

const passwordInput = z.object({
  current: z.string().min(1).max(200),
  next: z.string().min(1).max(200),
  repeat: z.string().min(1).max(200),
});
const nameInput = z.object({ id: z.uuid(), name: reqText(60) });
const confirmInput = nameInput.extend({ code: z.string().regex(/^\d{6}$/) });

/** The session this request came from (it stays signed in). */
const here = async () => (await requireOwner()).sessionId;

export async function changePasswordAction(input: z.input<typeof passwordInput>) {
  return action(passwordInput, input, async (v, ownerId) =>
    changePassword(ownerId, await here(), v),
  );
}

/** Returns the new authenticator's key and QR code, for this dialog only. */
export async function startAddFactorAction() {
  return action(
    z.undefined(),
    undefined,
    async (_v, ownerId) => startAddFactor(ownerId, (await requireOwner()).email),
    { revalidate: false },
  );
}

export async function confirmAddFactorAction(input: z.input<typeof confirmInput>) {
  return action(confirmInput, input, (v, ownerId) => confirmAddFactor(ownerId, v));
}

export async function renameFactorAction(input: z.input<typeof nameInput>) {
  return action(nameInput, input, (v, ownerId) => renameFactor(ownerId, v));
}

export async function removeFactorAction(id: string) {
  return action(z.uuid(), id, (v, ownerId) => removeFactor(ownerId, v));
}

export async function signOutOthersAction() {
  return action(z.undefined(), undefined, async (_v, ownerId) =>
    signOutOthers(ownerId, await here()),
  );
}
