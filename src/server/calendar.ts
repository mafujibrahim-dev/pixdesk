import "server-only";
import { and, eq, gte, inArray, isNotNull, lt, lte, ne, sql } from "drizzle-orm";
import { formatTime, fromLocalInput } from "@/lib/format";
import { retainerRuns, type CalendarEvent } from "@/lib/calendar";
import { fill, messages } from "@/lib/i18n";
import { formatMoney, type Currency } from "@/lib/money";
import { localDateKey, localDayBounds } from "@/lib/time";
import { db, live, schema as s } from "./core";

const t = messages.calendar;
const bounds = (day: string) => localDayBounds(fromLocalInput(`${day}T12:00`)!);

/** Everything with a date between two Dhaka days, for the calendar. */
export async function calendarEvents(
  ownerId: string,
  from: string,
  to: string,
  today: string,
): Promise<CalendarEvent[]> {
  const start = bounds(from).start;
  const end = bounds(to).end;
  const p = s.projects;
  const openProject = sql`coalesce(${s.projectStatuses.isClosed}, false) = false`;

  const [deadlines, paymentDues, tasks, followUps, invoices, retainers] = await Promise.all([
    db
      .select({ id: p.id, title: p.title, day: p.deadline, client: s.clients.name })
      .from(p)
      .innerJoin(s.clients, eq(s.clients.id, p.clientId))
      .leftJoin(s.projectStatuses, eq(s.projectStatuses.id, p.statusId))
      .where(
        and(
          live(p, ownerId),
          live(s.clients, ownerId),
          openProject,
          gte(p.deadline, from),
          lte(p.deadline, to),
        ),
      ),
    db
      .select({
        id: p.id,
        title: p.title,
        day: p.paymentDueDate,
        client: s.clients.name,
        value: p.valueMinor,
        currency: p.currency,
      })
      .from(p)
      .innerJoin(s.clients, eq(s.clients.id, p.clientId))
      .where(
        and(
          live(p, ownerId),
          live(s.clients, ownerId),
          gte(p.paymentDueDate, from),
          lte(p.paymentDueDate, to),
        ),
      ),
    db
      .select({
        id: s.tasks.id,
        title: s.tasks.title,
        dueAt: s.tasks.dueAt,
        projectId: s.tasks.projectId,
        project: p.title,
      })
      .from(s.tasks)
      .leftJoin(p, eq(p.id, s.tasks.projectId))
      .where(
        and(
          live(s.tasks, ownerId),
          ne(s.tasks.status, "done"),
          isNotNull(s.tasks.dueAt),
          gte(s.tasks.dueAt, start),
          lt(s.tasks.dueAt, end),
        ),
      ),
    db
      .select({
        id: s.clients.id,
        name: s.clients.name,
        company: s.clients.company,
        at: s.clients.nextFollowUpAt,
      })
      .from(s.clients)
      .where(
        and(
          live(s.clients, ownerId),
          isNotNull(s.clients.nextFollowUpAt),
          gte(s.clients.nextFollowUpAt, start),
          lt(s.clients.nextFollowUpAt, end),
        ),
      ),
    db
      .select({
        id: s.invoices.id,
        number: s.invoices.number,
        day: s.invoices.dueDate,
        client: s.clients.name,
        total: s.invoices.totalMinor,
        currency: s.invoices.currency,
      })
      .from(s.invoices)
      .innerJoin(s.clients, eq(s.clients.id, s.invoices.clientId))
      .where(
        and(
          live(s.invoices, ownerId),
          inArray(s.invoices.status, ["sent", "partially_paid"]),
          gte(s.invoices.dueDate, from),
          lte(s.invoices.dueDate, to),
        ),
      ),
    db
      .select({
        id: s.retainers.id,
        description: s.retainers.description,
        nextOn: s.retainers.nextOn,
        dayOfMonth: s.retainers.dayOfMonth,
        client: s.clients.name,
        clientId: s.retainers.clientId,
        amount: s.retainers.amountMinor,
        currency: s.retainers.currency,
      })
      .from(s.retainers)
      .innerJoin(s.clients, eq(s.clients.id, s.retainers.clientId))
      .where(
        and(
          live(s.retainers, ownerId),
          live(s.clients, ownerId),
          eq(s.retainers.active, true),
          lte(s.retainers.nextOn, to),
        ),
      ),
  ]);

  const out: CalendarEvent[] = [];
  for (const d of deadlines) {
    out.push({
      id: `deadline:${d.id}`,
      kind: "deadline",
      day: d.day!,
      time: null,
      title: d.title,
      subtitle: d.client,
      href: `/projects/${d.id}`,
      overdue: d.day! < today,
    });
  }
  for (const d of paymentDues) {
    out.push({
      id: `payment_due:${d.id}`,
      kind: "payment_due",
      day: d.day!,
      time: null,
      title: d.title,
      subtitle: [d.client, d.value ? formatMoney(d.value, d.currency as Currency) : null]
        .filter(Boolean)
        .join(" · "),
      href: `/projects/${d.id}`,
      overdue: false,
    });
  }
  for (const x of tasks) {
    const day = localDateKey(x.dueAt!);
    out.push({
      id: `task:${x.id}`,
      kind: "task",
      day,
      time: formatTime(x.dueAt!),
      title: x.title,
      subtitle: x.project ?? messages.tasks.personal,
      href: x.projectId ? `/projects/${x.projectId}` : "/my-day",
      overdue: day < today,
    });
  }
  for (const c of followUps) {
    const day = localDateKey(c.at!);
    out.push({
      id: `follow_up:${c.id}`,
      kind: "follow_up",
      day,
      time: formatTime(c.at!),
      title: fill(t.followUp, { name: c.name }),
      subtitle: c.company,
      href: `/clients/${c.id}`,
      overdue: day < today,
    });
  }
  for (const inv of invoices) {
    out.push({
      id: `invoice_due:${inv.id}`,
      kind: "invoice_due",
      day: inv.day,
      time: null,
      title: fill(t.invoiceDue, { number: inv.number }),
      subtitle: `${inv.client} · ${formatMoney(inv.total, inv.currency as Currency)}`,
      href: `/invoices/${inv.id}`,
      overdue: inv.day < today,
    });
  }
  for (const r of retainers) {
    for (const day of retainerRuns(r.nextOn, r.dayOfMonth, from, to)) {
      out.push({
        id: `retainer:${r.id}:${day}`,
        kind: "retainer",
        day,
        time: null,
        title: fill(t.retainerRun, { what: r.description }),
        subtitle: `${r.client} · ${formatMoney(r.amount, r.currency as Currency)}`,
        href: `/clients/${r.clientId}`,
        overdue: false,
      });
    }
  }
  const order = { deadline: 0, invoice_due: 1, payment_due: 2, retainer: 3, follow_up: 4, task: 5 };
  return out.sort(
    (a, b) =>
      a.day.localeCompare(b.day) ||
      order[a.kind] - order[b.kind] ||
      (a.time ?? "").localeCompare(b.time ?? "") ||
      a.title.localeCompare(b.title),
  );
}
