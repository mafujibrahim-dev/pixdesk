"use server";

import { z } from "zod";
import { WEBHOOK_EVENTS } from "@/lib/webhooks";
import { reqText } from "@/lib/validation/common";
import { action } from "../core";
import {
  deleteEndpoint,
  resendDelivery,
  rollSecret,
  saveEndpoint,
  sendTest,
  setEndpointActive,
} from "../webhooks";

const endpointInput = z.object({
  id: z.uuid().optional(),
  name: reqText(80),
  url: z.string().trim().min(1).max(500),
  events: z.array(z.enum(WEBHOOK_EVENTS)).max(WEBHOOK_EVENTS.length),
});

/** A new endpoint returns its signing secret once; it's never revalidated into a page. */
export async function saveWebhookAction(input: z.input<typeof endpointInput>) {
  return action(endpointInput, input, (v, ownerId) => saveEndpoint(ownerId, v));
}

export async function rollWebhookSecretAction(id: string) {
  return action(z.uuid(), id, (v, ownerId) => rollSecret(ownerId, v));
}

export async function testWebhookAction(id: string) {
  return action(z.uuid(), id, (v, ownerId) => sendTest(ownerId, v));
}

export async function setWebhookActiveAction(input: { id: string; active: boolean }) {
  return action(z.object({ id: z.uuid(), active: z.boolean() }), input, (v, ownerId) =>
    setEndpointActive(ownerId, v.id, v.active),
  );
}

export async function deleteWebhookAction(id: string) {
  return action(z.uuid(), id, (v, ownerId) => deleteEndpoint(ownerId, v));
}

export async function resendDeliveryAction(id: string) {
  return action(z.uuid(), id, (v, ownerId) => resendDelivery(ownerId, v));
}
