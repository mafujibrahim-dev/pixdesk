"use server";

import { z } from "zod";
import { ALERT_KINDS } from "@/lib/telegram";
import { todayKey } from "@/lib/time";
import { action } from "../core";
import { offsiteNow } from "../offsite";
import {
  maybeSendDigest,
  saveTelegramSettings,
  sendTestMessage,
  startLinking,
  unlink,
} from "../telegram";

const none = z.object({});

export async function startLinkingAction() {
  return action(none, {}, (_v, ownerId) => startLinking(ownerId), { revalidate: false });
}

export async function unlinkTelegramAction() {
  return action(none, {}, (_v, ownerId) => unlink(ownerId));
}

export async function telegramTestAction() {
  return action(none, {}, (_v, ownerId) => sendTestMessage(ownerId), { revalidate: false });
}

/** Sends the encrypted backup copy to your chat now. */
export async function offsiteNowAction() {
  return action(none, {}, (_v, ownerId) => offsiteNow(ownerId, todayKey()));
}

export async function digestNowAction() {
  return action(none, {}, (_v, ownerId) => maybeSendDigest(ownerId, new Date(), true));
}

const settingsInput = z.object({
  digestTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  digestDays: z.array(z.number().int().min(0).max(6)).max(7),
  digestWhenOverdue: z.boolean(),
  alerts: z.array(z.enum(ALERT_KINDS)).max(ALERT_KINDS.length),
  quiet: z.boolean(),
});

export async function saveTelegramSettingsAction(input: z.input<typeof settingsInput>) {
  return action(settingsInput, input, (v, ownerId) => saveTelegramSettings(ownerId, v));
}
