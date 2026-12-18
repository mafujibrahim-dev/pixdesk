"use server";

import { z } from "zod";
import {
  billTimeInput,
  timeEntryInput,
  timerStartInput,
  timerStopInput,
  type BillTimeInput,
  type TimeEntryInput,
  type TimerStartInput,
} from "@/lib/validation/time";
import { action } from "../core";
import { billTime } from "../hourly";
import { saveTimeEntry, startTimer, stopTimer, timeTargets } from "../time";

export async function startTimerAction(input: TimerStartInput) {
  return action(timerStartInput, input, (v, ownerId) => startTimer(ownerId, v));
}

export async function stopTimerAction(input: z.input<typeof timerStopInput>) {
  return action(timerStopInput, input, (v, ownerId) => stopTimer(ownerId, v.endAt));
}

export async function saveTimeEntryAction(input: TimeEntryInput) {
  return action(timeEntryInput, input, (v, ownerId) => saveTimeEntry(ownerId, v));
}

/** Pickers for the timer dialog (read-only). */
export async function timeTargetsAction() {
  return action(z.object({}), {}, (_v, ownerId) => timeTargets(ownerId), { revalidate: false });
}

/** Unbilled time → lines on the client's draft invoice (or a new draft). */
export async function billTimeAction(input: BillTimeInput) {
  return action(billTimeInput, input, (v, ownerId) => billTime(ownerId, v));
}
