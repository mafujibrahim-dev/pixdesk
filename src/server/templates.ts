import "server-only";
import { and, asc, eq, isNotNull, isNull } from "drizzle-orm";
import type { z } from "zod";
import { fromLocalInput, toLocalInput } from "@/lib/format";
import { messages } from "@/lib/i18n";
import { minorToInput, parseToMinor, type Currency } from "@/lib/money";
import { DEFAULT_WORK_DAYS, todayKey } from "@/lib/time";
import { addWorkDays, STARTER_TEMPLATES, workDaysAfter, type TemplateTask } from "@/lib/templates";
import { amountToMinor } from "@/lib/validation/common";
import {
  storedChecklist,
  storedTasks,
  type templateInput,
  type TemplateInput,
} from "@/lib/validation/templates";
import { db, live, logActivity, schema as s, UserError, type Tx } from "./core";

const pt = s.projectTemplates;
const t = messages.templates;

export type TemplateRow = {
  id: string;
  name: string;
  serviceType: string | null;
  pricingType: "fixed" | "hourly" | "retainer";
  valueMinor: string | null;
  hourlyRateMinor: string | null;
  currency: Currency;
  revisionsIncluded: number;
  extraRevisionPriceMinor: string | null;
  description: string | null;
  tasks: TemplateTask[];
  checklist: string[];
};

const str = (v: bigint | null) => (v === null ? null : v.toString());

/** Seeds the starter templates once per account (claimed by compare-and-set on the flag). */
export async function ensureStarterTemplates(ownerId: string) {
  await db.transaction(async (tx) => {
    const claimed = await tx
      .update(s.settings)
      .set({ templatesSeeded: true })
      .where(and(eq(s.settings.ownerId, ownerId), eq(s.settings.templatesSeeded, false)))
      .returning({ ownerId: s.settings.ownerId });
    if (!claimed.length) return;
    await tx.insert(pt).values(
      STARTER_TEMPLATES.map((x) => ({
        ownerId,
        name: x.name,
        serviceType: x.serviceType,
        pricingType: x.pricingType,
        valueMinor: parseToMinor(x.value, x.currency),
        currency: x.currency,
        revisionsIncluded: x.revisionsIncluded,
        extraRevisionPriceMinor: parseToMinor(x.extraRevisionPrice, x.currency),
        description: x.description,
        tasks: x.tasks,
        checklist: x.checklist,
      })),
    );
  });
}

export async function listTemplates(ownerId: string): Promise<TemplateRow[]> {
  await ensureStarterTemplates(ownerId);
  const rows = await db.select().from(pt).where(live(pt, ownerId)).orderBy(asc(pt.name));
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    serviceType: r.serviceType,
    pricingType: r.pricingType,
    valueMinor: str(r.valueMinor),
    hourlyRateMinor: str(r.hourlyRateMinor),
    currency: r.currency as Currency,
    revisionsIncluded: r.revisionsIncluded,
    extraRevisionPriceMinor: str(r.extraRevisionPriceMinor),
    description: r.description,
    tasks: storedTasks.parse(r.tasks),
    checklist: storedChecklist.parse(r.checklist),
  }));
}

/** Form values for a template (also used to fill the new-project form). */
export function templateToInput(r: TemplateRow): TemplateInput & { id: string } {
  return {
    id: r.id,
    name: r.name,
    serviceType: r.serviceType ?? "",
    pricingType: r.pricingType,
    value: minorToInput(r.valueMinor, r.currency),
    hourlyRate: minorToInput(r.hourlyRateMinor, r.currency),
    currency: r.currency,
    revisionsIncluded: r.revisionsIncluded,
    extraRevisionPrice: minorToInput(r.extraRevisionPriceMinor, r.currency),
    description: r.description ?? "",
    tasks: r.tasks,
    checklist: r.checklist,
  };
}

export async function saveTemplate(ownerId: string, v: z.output<typeof templateInput>) {
  const values = {
    name: v.name,
    serviceType: v.serviceType || null,
    pricingType: v.pricingType,
    valueMinor: amountToMinor(v.value, v.currency),
    hourlyRateMinor: v.pricingType === "hourly" ? amountToMinor(v.hourlyRate, v.currency) : null,
    currency: v.currency,
    revisionsIncluded: v.revisionsIncluded,
    extraRevisionPriceMinor: amountToMinor(v.extraRevisionPrice, v.currency),
    description: v.description || null,
    tasks: v.tasks,
    checklist: v.checklist,
  };
  return db.transaction(async (tx) => {
    if (v.id) {
      const [before] = await tx
        .select({ name: pt.name })
        .from(pt)
        .where(and(live(pt, ownerId), eq(pt.id, v.id)));
      if (!before) throw new UserError(messages.trash.notFound);
      await tx.update(pt).set(values).where(eq(pt.id, v.id));
      await logActivity(tx, ownerId, {
        entityType: "template",
        entityId: v.id,
        action: "updated",
        summary: `${messages.activity.kinds.template}: ${before.name} → ${v.name}`,
      });
      return v.id;
    }
    const [row] = await tx
      .insert(pt)
      .values({ ownerId, ...values })
      .returning({ id: pt.id });
    await logActivity(tx, ownerId, {
      entityType: "template",
      entityId: row!.id,
      action: "created",
      summary: `${messages.activity.kinds.template}: ${v.name}`,
    });
    return row!.id;
  });
}

async function workDaysOf(tx: Tx, ownerId: string) {
  const [r] = await tx
    .select({ workDays: s.settings.workDays })
    .from(s.settings)
    .where(eq(s.settings.ownerId, ownerId));
  return r?.workDays ?? [...DEFAULT_WORK_DAYS];
}

/**
 * A new project's tasks and checklist from a template, inside the project's transaction. Due
 * dates are the template's work-day offsets from `start` (5 pm Dhaka).
 */
export async function applyTemplate(
  tx: Tx,
  ownerId: string,
  templateId: string,
  projectId: string,
  start: string,
) {
  const [tpl] = await tx
    .select({ tasks: pt.tasks, checklist: pt.checklist })
    .from(pt)
    .where(and(live(pt, ownerId), eq(pt.id, templateId)));
  if (!tpl) throw new UserError(messages.trash.notFound);
  const tasks = storedTasks.parse(tpl.tasks);
  const checklist = storedChecklist.parse(tpl.checklist);
  const workDays = await workDaysOf(tx, ownerId);
  if (tasks.length) {
    await tx.insert(s.tasks).values(
      tasks.map((x, n) => ({
        ownerId,
        projectId,
        title: x.title,
        priority: x.priority,
        dueAt: fromLocalInput(`${addWorkDays(start, x.dueAfterDays, workDays)}T17:00`),
        sortOrder: n,
      })),
    );
  }
  if (checklist.length) {
    await tx
      .insert(s.checklistItems)
      .values(checklist.map((text, n) => ({ ownerId, projectId, text, sortOrder: n })));
  }
  return { tasks: tasks.length, checklist: checklist.length };
}

/** Copies a project's settings, open and done tasks and project checklist into a new template. */
export async function saveProjectAsTemplate(ownerId: string, projectId: string) {
  return db.transaction(async (tx) => {
    const [p] = await tx
      .select()
      .from(s.projects)
      .where(and(live(s.projects, ownerId), eq(s.projects.id, projectId)));
    if (!p) throw new UserError(messages.trash.notFound);
    const [tasks, items, workDays] = await Promise.all([
      tx
        .select({ title: s.tasks.title, priority: s.tasks.priority, dueAt: s.tasks.dueAt })
        .from(s.tasks)
        .where(and(live(s.tasks, ownerId), eq(s.tasks.projectId, projectId)))
        .orderBy(asc(s.tasks.sortOrder), asc(s.tasks.createdAt)),
      tx
        .select({ text: s.checklistItems.text })
        .from(s.checklistItems)
        .where(
          and(
            live(s.checklistItems, ownerId),
            eq(s.checklistItems.projectId, projectId),
            isNull(s.checklistItems.taskId),
            isNotNull(s.checklistItems.projectId),
          ),
        )
        .orderBy(asc(s.checklistItems.sortOrder)),
      workDaysOf(tx, ownerId),
    ]);
    const start = p.startDate ?? (p.createdAt ? todayKey(p.createdAt) : todayKey());
    const name = p.title.slice(0, 120);
    const [row] = await tx
      .insert(pt)
      .values({
        ownerId,
        name,
        serviceType: p.serviceType,
        pricingType: p.pricingType,
        valueMinor: p.valueMinor,
        hourlyRateMinor: p.hourlyRateMinor,
        currency: p.currency,
        revisionsIncluded: p.revisionsIncluded,
        extraRevisionPriceMinor: p.extraRevisionPriceMinor,
        description: p.description,
        tasks: tasks.slice(0, 60).map((x) => ({
          title: x.title.slice(0, 200),
          priority: x.priority,
          dueAfterDays: x.dueAt
            ? workDaysAfter(start, toLocalInput(x.dueAt).slice(0, 10), workDays)
            : 0,
        })),
        checklist: items.slice(0, 60).map((x) => x.text.slice(0, 300)),
      })
      .returning({ id: pt.id });
    await logActivity(tx, ownerId, {
      entityType: "template",
      entityId: row!.id,
      action: "created",
      summary: `${messages.activity.kinds.template}: ${name} (${p.title})`,
    });
    return { id: row!.id, name };
  });
}
