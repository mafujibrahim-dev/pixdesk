"use server";

import {
  billRevisionInput,
  revisionInput,
  type BillRevisionInput,
  type RevisionInput,
} from "@/lib/validation/project";
import { action } from "../core";
import { billRevision, saveRevision } from "../revisions";

export async function saveRevisionAction(input: RevisionInput) {
  return action(revisionInput, input, (v, ownerId) => saveRevision(ownerId, v));
}

/** An extra revision → a line on the client's draft invoice (or a new draft), once. */
export async function billRevisionAction(input: BillRevisionInput) {
  return action(billRevisionInput, input, (v, ownerId) => billRevision(ownerId, v));
}
