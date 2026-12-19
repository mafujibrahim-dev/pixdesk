"use server";

import { z } from "zod";
import { optUuid, reqText } from "@/lib/validation/common";
import { action } from "../core";
import { createInboundLink, revokeInboundLink } from "../inbox";

const linkInput = z.object({
  purpose: z.enum(["lead", "calendar"]),
  name: reqText(80),
  leadSourceId: optUuid,
});

/** Returns the link's URL once; only its hash is stored. */
export async function createInboundLinkAction(input: z.input<typeof linkInput>) {
  return action(linkInput, input, (v, ownerId) => createInboundLink(ownerId, v));
}

export async function revokeInboundLinkAction(id: string) {
  return action(z.uuid(), id, (v, ownerId) => revokeInboundLink(ownerId, v));
}
