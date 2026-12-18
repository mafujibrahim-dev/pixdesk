"use server";

import { z } from "zod";
import { action, withReminderCheck } from "../core";
import { purge, restore, softDelete } from "../trash";

const ref = z.object({
  type: z.enum([
    "client",
    "project",
    "task",
    "note",
    "link",
    "update",
    "checklist",
    "payment",
    "invoice",
    "expense",
    "retainer",
    "time",
    "revision",
    "template",
    "vault",
  ]),
  id: z.uuid(),
});
export type TrashRef = z.infer<typeof ref>;

export async function trashItem(input: TrashRef) {
  return action(ref, input, ({ type, id }, ownerId) => softDelete(ownerId, type, id));
}

export async function restoreItem(input: TrashRef) {
  return action(ref, input, ({ type, id }, ownerId) =>
    withReminderCheck(ownerId, restore(ownerId, type, id)),
  );
}

export async function purgeItem(input: TrashRef) {
  return action(ref, input, async ({ type, id }, ownerId) => {
    await purge(ownerId, type, id);
  });
}
