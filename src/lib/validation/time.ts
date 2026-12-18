import { z } from "zod";
import { messages } from "@/lib/i18n";
import { parseDuration } from "@/lib/timekeeping";
import { optDateTimeLocal, optText, optUuid } from "./common";

const t = messages.time;

export const timerStartInput = z.object({
  projectId: optUuid,
  taskId: optUuid,
  note: optText(300),
});
export type TimerStartInput = z.input<typeof timerStartInput>;

/** Stop now, or at a time you type (for a timer you forgot to stop). */
export const timerStopInput = z.object({ endAt: optDateTimeLocal });

const clock = z
  .string()
  .trim()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, t.timeInvalid);

/** A manual entry: a day, a start time, and either an end time or a duration ("1h 30m"). */
export const timeEntryInput = z
  .object({
    id: z.uuid().optional(),
    projectId: optUuid,
    taskId: optUuid,
    day: z.iso.date(messages.errors.date),
    start: clock.default("09:00"),
    end: z.union([z.literal(""), clock]).default(""),
    duration: z.string().trim().max(20).default(""),
    note: optText(300),
    billable: z.boolean().default(true),
  })
  .superRefine((v, ctx) => {
    if (v.end) {
      if (v.end <= v.start)
        ctx.addIssue({ code: "custom", path: ["end"], message: t.endBeforeStart });
    } else if (parseDuration(v.duration) === null) {
      ctx.addIssue({ code: "custom", path: ["duration"], message: t.durationInvalid });
    }
  });
export type TimeEntryInput = z.input<typeof timeEntryInput>;

export const timeIdInput = z.object({ id: z.uuid() });

/** Bill a project's unbilled time onto the client's draft invoice. */
export const billTimeInput = z.object({
  projectId: z.uuid(),
  by: z.enum(["task", "total"]).default("task"),
  /** Rate per hour in the project's currency, as typed. */
  rate: z.string().trim().min(1, messages.hourly.rateRequired).max(20),
});
export type BillTimeInput = z.input<typeof billTimeInput>;
