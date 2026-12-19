/** Webhook event names and the activity → event rule. No Node imports (used in the browser). */

/** Events PixDesk sends to your webhooks (from the spec), plus a test event. */
export const WEBHOOK_EVENTS = [
  "client.created",
  "client.stage_changed",
  "project.status_changed",
  "task.completed",
  "task.overdue",
  "invoice.sent",
  "invoice.paid",
  "payment.received",
] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];
export const TEST_EVENT = "webhook.test";

/**
 * The event an activity-log row means, if any. Called inside the same transaction as the change,
 * so an event exists exactly when its change was committed.
 */
export function eventForActivity(a: {
  entityType: string;
  action: string;
  before?: unknown;
  after?: unknown;
}): { type: WebhookEvent; previous: Record<string, unknown> | null } | null {
  const { entityType: e, action } = a;
  if (e === "client" && action === "created") return { type: "client.created", previous: null };
  if (e === "client" && action === "stage_changed")
    return { type: "client.stage_changed", previous: { stage: a.before ?? null } };
  if (e === "project" && action === "status_changed")
    return { type: "project.status_changed", previous: { statusId: a.before ?? null } };
  if (e === "task" && action === "completed") return { type: "task.completed", previous: null };
  if (e === "payment" && action === "created") return { type: "payment.received", previous: null };
  if (e === "invoice" && action === "status_changed") {
    if (a.after === "sent" && a.before === "draft")
      return { type: "invoice.sent", previous: { status: "draft" } };
    if (a.after === "paid") return { type: "invoice.paid", previous: { status: a.before ?? null } };
  }
  return null;
}
