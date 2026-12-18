import "server-only";
import { and, eq, gte, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { fromLocalInput } from "@/lib/format";
import { perHour, hoursQtyMilli, timeLines } from "@/lib/hourly";
import { fill, messages } from "@/lib/i18n";
import { monthRange } from "@/lib/date-range";
import { parseToMinor, type Currency } from "@/lib/money";
import { localDayBounds, todayKey } from "@/lib/time";
import { hoursText } from "@/lib/timekeeping";
import { db, live, schema as s, UserError } from "./core";
import { addToDraft } from "./invoices";
import type { ProjectRow } from "./projects";

const te = s.timeEntries;
const t = messages.hourly;

function dayStart(day: string) {
  return localDayBounds(fromLocalInput(`${day}T12:00`)!).start;
}

export type ProjectHourly = {
  /** Value (or this month's retainer) ÷ hours, in the project's currency, minor units. */
  rate: string | null;
  basis: "fixed" | "hourly" | "retainer";
  /** Seconds the rate is based on (all time, or this month for a retainer). */
  seconds: number;
  /** Net received in ৳ (stored on each payment) ÷ all hours. */
  receivedBdtRate: string | null;
};

/** The effective hourly rate shown on a project. */
export async function projectHourly(
  ownerId: string,
  project: Pick<ProjectRow, "id" | "pricingType" | "valueMinor" | "hourlyRateMinor">,
  totalSeconds: number,
): Promise<ProjectHourly> {
  const [received] = await db
    .select({ netBdt: sql<string>`coalesce(sum(${s.payments.netBdtMinor}), 0)::text` })
    .from(s.payments)
    .where(and(live(s.payments, ownerId), eq(s.payments.projectId, project.id)));
  const receivedBdt = BigInt(received?.netBdt ?? "0");
  const receivedBdtRate = receivedBdt > 0n ? perHour(receivedBdt, totalSeconds) : null;
  const out = (rate: bigint | null, seconds: number): ProjectHourly => ({
    rate: rate?.toString() ?? null,
    basis: project.pricingType,
    seconds,
    receivedBdtRate: receivedBdtRate?.toString() ?? null,
  });

  if (project.pricingType === "hourly") {
    return out(project.hourlyRateMinor ? BigInt(project.hourlyRateMinor) : null, totalSeconds);
  }
  if (project.pricingType === "retainer") {
    // This month's retainer (an active one on the project, else the project value) ÷ this month's hours.
    const month = monthRange(todayKey().slice(0, 7));
    const [[ret], [hours]] = await Promise.all([
      db
        .select({ amount: s.retainers.amountMinor })
        .from(s.retainers)
        .where(
          and(
            live(s.retainers, ownerId),
            eq(s.retainers.projectId, project.id),
            eq(s.retainers.active, true),
          ),
        )
        .limit(1),
      db
        .select({ seconds: sql<number>`coalesce(sum(${te.seconds}), 0)::int` })
        .from(te)
        .where(
          and(
            live(te, ownerId),
            eq(te.projectId, project.id),
            gte(te.startedAt, dayStart(month.from)),
            lt(te.startedAt, localDayBounds(fromLocalInput(`${month.to}T12:00`)!).end),
          ),
        ),
    ]);
    const amount = ret?.amount ?? (project.valueMinor ? BigInt(project.valueMinor) : null);
    const secs = hours?.seconds ?? 0;
    return out(amount === null ? null : perHour(amount, secs), secs);
  }
  return out(
    project.valueMinor ? perHour(BigInt(project.valueMinor), totalSeconds) : null,
    totalSeconds,
  );
}

/** Unbilled, billable, finished time on a project. */
export async function unbilledTime(ownerId: string, projectId: string) {
  return db
    .select({
      id: te.id,
      seconds: sql<number>`${te.seconds}`,
      taskId: te.taskId,
      taskTitle: s.tasks.title,
    })
    .from(te)
    .leftJoin(s.tasks, eq(s.tasks.id, te.taskId))
    .where(
      and(
        live(te, ownerId),
        eq(te.projectId, projectId),
        eq(te.billable, true),
        isNull(te.invoiceItemId),
        isNotNull(te.endedAt),
      ),
    );
}

/**
 * Bills a project's unbilled time at `rateMinor` per hour, as lines on the client's draft
 * invoice (or a new draft). The entries are marked billed in the same transaction, and only if
 * nobody billed them in the meantime, so time is never billed twice.
 */
export async function billTime(
  ownerId: string,
  v: { projectId: string; by: "task" | "total"; rate: string },
) {
  const [project] = await db
    .select({
      title: s.projects.title,
      clientId: s.projects.clientId,
      currency: s.projects.currency,
    })
    .from(s.projects)
    .where(and(live(s.projects, ownerId), eq(s.projects.id, v.projectId)));
  if (!project) throw new UserError(messages.time.projectGone);
  const entries = await unbilledTime(ownerId, v.projectId);
  if (!entries.length) throw new UserError(t.nothingToBill);

  const groups = timeLines(entries, v.by, project.title);
  const currency = project.currency as Currency;
  let rateMinor: bigint;
  try {
    rateMinor = parseToMinor(v.rate, currency);
  } catch {
    rateMinor = 0n;
  }
  if (rateMinor <= 0n) throw new UserError(messages.errors.amount);
  const res = await addToDraft(
    ownerId,
    {
      clientId: project.clientId,
      currency,
      lines: groups.map((g) => ({
        projectId: v.projectId,
        description: fill(t.lineDescription, {
          what: g.description,
          hours: hoursText(g.seconds),
        }),
        qtyMilli: hoursQtyMilli(g.seconds),
        unitMinor: rateMinor,
      })),
    },
    async (tx, itemIds) => {
      for (const [n, g] of groups.entries()) {
        const updated = await tx
          .update(te)
          .set({ invoiceItemId: itemIds[n]! })
          .where(and(live(te, ownerId), isNull(te.invoiceItemId), inArray(te.id, g.entryIds)))
          .returning({ id: te.id });
        if (updated.length !== g.entryIds.length) throw new UserError(t.billedMeanwhile);
      }
    },
  );
  return { ...res, seconds: groups.reduce((a, g) => a + g.seconds, 0) };
}
