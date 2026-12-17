"use server";

import { z } from "zod";
import { fromLocalInput } from "@/lib/format";
import { bulkStageInput, clientInput, moveInput, type ClientInput } from "@/lib/validation/client";
import { optDateTimeLocal } from "@/lib/validation/common";
import { bulkSetStage, moveClient, saveClient, setFollowUp } from "../clients";
import { action, withReminderCheck } from "../core";
import { softDelete } from "../trash";

export async function saveClientAction(input: ClientInput) {
  return action(clientInput, input, (v, ownerId) =>
    withReminderCheck(ownerId, saveClient(ownerId, v)),
  );
}

export async function moveClientAction(input: z.input<typeof moveInput>) {
  return action(moveInput, input, (v, ownerId) => moveClient(ownerId, v));
}

export async function bulkStageAction(input: z.input<typeof bulkStageInput>) {
  return action(bulkStageInput, input, (v, ownerId) => bulkSetStage(ownerId, v));
}

const bulkIds = z.object({ ids: z.array(z.uuid()).min(1).max(500) });
export async function bulkDeleteClientsAction(input: z.input<typeof bulkIds>) {
  return action(bulkIds, input, async ({ ids }, ownerId) => {
    for (const id of ids) await softDelete(ownerId, "client", id);
    return ids;
  });
}

const followUp = z.object({ id: z.uuid(), at: optDateTimeLocal });
export async function setFollowUpAction(input: z.input<typeof followUp>) {
  return action(followUp, input, ({ id, at }, ownerId) =>
    withReminderCheck(ownerId, setFollowUp(ownerId, id, at ? fromLocalInput(at) : null)),
  );
}
