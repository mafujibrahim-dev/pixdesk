import type { BadgeTone } from "@/components/ui/misc";
import { messages } from "@/lib/i18n";

/** Client pipeline. Fixed (analytics depend on it), so it's an enum, not a table. */
export const STAGES = ["new_lead", "opportunity", "proposal_sent", "won", "lost"] as const;
export type Stage = (typeof STAGES)[number];

export const STAGE_TONE: Record<Stage, BadgeTone> = {
  new_lead: "blue",
  opportunity: "violet",
  proposal_sent: "amber",
  won: "green",
  lost: "slate",
};

export function stageLabel(stage: Stage): string {
  return messages.clients.stages[stage];
}

export const PRIORITIES = ["low", "medium", "high", "urgent"] as const;
export type Priority = (typeof PRIORITIES)[number];
export const PRIORITY_TONE: Record<Priority, BadgeTone> = {
  low: "slate",
  medium: "blue",
  high: "amber",
  urgent: "red",
};

export const TASK_STATUSES = ["todo", "doing", "done"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

/** Colours a project status can use (stored as a name in project_statuses.color). */
export const STATUS_TONES: Record<string, BadgeTone> = {
  slate: "slate",
  gray: "slate",
  blue: "blue",
  violet: "violet",
  purple: "violet",
  amber: "amber",
  yellow: "amber",
  orange: "amber",
  green: "green",
  emerald: "green",
  red: "red",
};
export function statusTone(color: string | null | undefined): BadgeTone {
  return (color && STATUS_TONES[color]) || "slate";
}
