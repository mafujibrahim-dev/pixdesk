/** Project templates: work-day offsets and the starter set. Pure. */
import { addDaysKey, weekdayOf } from "./timekeeping";

/**
 * The day `n` work days after `start` (date keys). Day 0 is the start itself, moved forward to
 * the first work day if it isn't one.
 */
export function addWorkDays(start: string, n: number, workDays: readonly number[]): string {
  if (!workDays.length) return addDaysKey(start, n);
  let d = start;
  while (!workDays.includes(weekdayOf(d))) d = addDaysKey(d, 1);
  for (let left = n; left > 0;) {
    d = addDaysKey(d, 1);
    if (workDays.includes(weekdayOf(d))) left--;
  }
  return d;
}

/** Work days from `start` to `day` (the inverse of addWorkDays; 0 if `day` is on or before it). */
export function workDaysAfter(start: string, day: string, workDays: readonly number[]): number {
  if (day <= start || !workDays.length) return 0;
  let n = 0;
  for (let d = addDaysKey(start, 1); d <= day; d = addDaysKey(d, 1)) {
    if (workDays.includes(weekdayOf(d))) n++;
  }
  return n;
}

export type TemplateTask = {
  title: string;
  priority: "low" | "medium" | "high" | "urgent";
  dueAfterDays: number;
};

export type StarterTemplate = {
  name: string;
  serviceType: string;
  pricingType: "fixed" | "hourly" | "retainer";
  /** Major units, as typed. */
  value: string;
  currency: "USD";
  revisionsIncluded: number;
  extraRevisionPrice: string;
  description: string;
  tasks: TemplateTask[];
  checklist: string[];
};

/** Editable starters seeded once per account (prices are guesses; change them in Settings). */
export const STARTER_TEMPLATES: StarterTemplate[] = [
  {
    name: "GTM + GA4 setup",
    serviceType: "Tracking setup",
    pricingType: "fixed",
    value: "450",
    currency: "USD",
    revisionsIncluded: 2,
    extraRevisionPrice: "40",
    description: "Clean GTM container, GA4 with ecommerce events and consent mode v2.",
    tasks: [
      { title: "Get GTM, GA4 and site access", priority: "high", dueAfterDays: 0 },
      { title: "Audit existing GTM container and tags", priority: "medium", dueAfterDays: 1 },
      { title: "Build GA4 ecommerce data layer", priority: "high", dueAfterDays: 3 },
      { title: "Set up consent mode v2", priority: "medium", dueAfterDays: 4 },
      { title: "QA events in DebugView and Tag Assistant", priority: "high", dueAfterDays: 5 },
      { title: "Hand over: report and walkthrough", priority: "medium", dueAfterDays: 6 },
    ],
    checklist: [
      "Access confirmed",
      "Measurement plan agreed",
      "Conversions marked in GA4",
      "Container published with version notes",
    ],
  },
  {
    name: "Meta CAPI server-side",
    serviceType: "Server-side tracking",
    pricingType: "fixed",
    value: "600",
    currency: "USD",
    revisionsIncluded: 2,
    extraRevisionPrice: "50",
    description:
      "Meta Conversions API through a server GTM container (Stape), deduplicated with the pixel.",
    tasks: [
      { title: "Get Business Manager, pixel and GTM access", priority: "high", dueAfterDays: 0 },
      {
        title: "Set up Stape server container and custom domain",
        priority: "high",
        dueAfterDays: 1,
      },
      { title: "Send web events to the server container", priority: "medium", dueAfterDays: 2 },
      { title: "Configure Meta CAPI tag with event_id dedup", priority: "high", dueAfterDays: 3 },
      {
        title: "Check Event Match Quality and dedup in Events Manager",
        priority: "high",
        dueAfterDays: 5,
      },
      { title: "Hand over: report and walkthrough", priority: "medium", dueAfterDays: 6 },
    ],
    checklist: [
      "Domain DNS record added",
      "Test events seen in Events Manager",
      "Deduplication confirmed",
      "EMQ 6+ on purchase",
    ],
  },
  {
    name: "Google Ads audit",
    serviceType: "Audit",
    pricingType: "fixed",
    value: "300",
    currency: "USD",
    revisionsIncluded: 1,
    extraRevisionPrice: "30",
    description:
      "Account, conversion tracking and wasted-spend review with a prioritised fix list.",
    tasks: [
      { title: "Get read access to Google Ads and GA4", priority: "high", dueAfterDays: 0 },
      { title: "Check conversion tracking and attribution", priority: "high", dueAfterDays: 1 },
      { title: "Review structure, bidding and budgets", priority: "medium", dueAfterDays: 2 },
      { title: "Search terms and wasted spend", priority: "medium", dueAfterDays: 3 },
      { title: "Write audit report with priorities", priority: "high", dueAfterDays: 4 },
      { title: "Walkthrough call", priority: "medium", dueAfterDays: 5 },
    ],
    checklist: ["Access confirmed", "Report sent", "Follow-up offer sent"],
  },
];
