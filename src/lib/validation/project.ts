import { z } from "zod";
import { PRIORITIES, TASK_STATUSES } from "@/config/stages";
import { messages } from "@/lib/i18n";
import {
  currency,
  optAmount,
  optDate,
  optDateTimeLocal,
  optText,
  optUrl,
  optUuid,
  reqText,
} from "./common";

export const projectInput = z
  .object({
    id: z.uuid().optional(),
    clientId: z.uuid(messages.projects.clientRequired),
    title: reqText(160),
    serviceType: optText(80),
    pricingType: z.enum(["fixed", "hourly", "retainer"]).default("fixed"),
    value: optAmount,
    hourlyRate: optAmount,
    currency: currency.default("USD"),
    statusId: optUuid,
    startDate: optDate,
    deadline: optDate,
    paymentDueDate: optDate,
    revisionsIncluded: z.coerce.number().int().min(0).max(99).default(0),
    /** Price of each revision past the included ones (project currency); empty = ask when billing. */
    extraRevisionPrice: optAmount,
    description: optText(4000),
    sourcePlatform: optText(60),
    /** New projects only: copy this template's tasks and checklist. */
    templateId: optUuid,
  })
  .superRefine((v, ctx) => {
    if (v.startDate && v.deadline && v.deadline < v.startDate) {
      ctx.addIssue({
        code: "custom",
        path: ["deadline"],
        message: messages.projects.deadlineBeforeStart,
      });
    }
  });
export type ProjectInput = z.input<typeof projectInput>;

export const moveProjectInput = z.object({
  id: z.uuid(),
  statusId: optUuid,
  orderedIds: z.array(z.uuid()).max(500).default([]),
});

export const repeatOptions = ["none", "daily", "weekly", "monthly"] as const;

export const taskInput = z.object({
  id: z.uuid().optional(),
  title: reqText(200),
  projectId: optUuid,
  priority: z.enum(PRIORITIES).default("medium"),
  status: z.enum(TASK_STATUSES).default("todo"),
  dueAt: optDateTimeLocal,
  repeat: z.enum(repeatOptions).default("none"),
  pinToday: z.boolean().default(false),
});
export type TaskInput = z.input<typeof taskInput>;

export const quickTaskInput = z.object({
  title: reqText(200),
  projectId: optUuid,
  /** "today" sets the due date to today 17:00 Dhaka; "none" leaves it empty. */
  due: z.enum(["today", "none"]).default("today"),
});

export const linkInput = z
  .object({
    clientId: optUuid,
    projectId: optUuid,
    label: optText(120),
    url: optUrl.refine((v) => v.length > 0, messages.errors.required),
  })
  .refine((v) => v.clientId || v.projectId, messages.errors.invalid);

export const noteInput = z.object({ clientId: z.uuid(), body: reqText(4000) });

export const updateInput = z.object({
  projectId: z.uuid(),
  body: reqText(4000),
  type: z.enum(["update", "client_feedback", "revision_request"]).default("update"),
});

export const checklistAddInput = z
  .object({ projectId: optUuid, taskId: optUuid, text: reqText(300) })
  .refine((v) => Boolean(v.projectId) !== Boolean(v.taskId), messages.errors.invalid);

export const revisionInput = z.object({
  id: z.uuid().optional(),
  projectId: z.uuid(),
  requestedOn: z.iso.date(messages.errors.date),
  description: reqText(500),
  countsAgainstIncluded: z.boolean().default(true),
});
export type RevisionInput = z.input<typeof revisionInput>;

export const billRevisionInput = z.object({
  id: z.uuid(),
  /** Price in the project's currency; saved to the project when it has none yet. */
  price: optAmount,
});
export type BillRevisionInput = z.input<typeof billRevisionInput>;
