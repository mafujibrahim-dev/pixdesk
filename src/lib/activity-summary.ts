import { messages } from "@/lib/i18n";

type Kind = keyof typeof messages.activity.kinds;

/** Shortens long text (notes, updates) for one-line summaries. */
export function truncate(text: string, max = 48): string {
  const oneLine = text.replace(/\s+/g, " ").trim();
  return oneLine.length > max ? `${oneLine.slice(0, max - 1).trimEnd()}…` : oneLine;
}

/** How an entity is named in the activity log: clients and projects by name, others by kind. */
export function activityLabel(kind: Kind, label: string): string {
  if (kind === "client" || kind === "project") return label;
  return `${messages.activity.kinds[kind]} “${truncate(label)}”`;
}

/** "Entity: Before → After", with an optional note in brackets. */
export function changeSummary(
  entity: string,
  before: string,
  after: string,
  note?: string,
): string {
  return `${entity}: ${before} → ${after}${note ? ` (${note})` : ""}`;
}
