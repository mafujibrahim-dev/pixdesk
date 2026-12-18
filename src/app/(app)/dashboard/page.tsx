import {
  CalendarCheck,
  FileWarning,
  FolderKanban,
  LayoutDashboard,
  Timer,
  Trophy,
  Users,
  Wallet,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ActivityFeed } from "@/components/activity-feed";
import { EmptyState } from "@/components/empty-state";
import { FollowUps } from "@/components/my-day/follow-ups";
import { ProjectSummaryList } from "@/components/projects/project-summary-list";
import { TaskList } from "@/components/tasks/task-list";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/misc";
import { STAGE_TONE, stageLabel } from "@/config/stages";
import { requireOwner } from "@/lib/auth/session";
import { monthLabel } from "@/lib/date-range";
import { formatDate } from "@/lib/format";
import { fill, messages } from "@/lib/i18n";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { todayKey } from "@/lib/time";
import { loadDashboard } from "@/server/dashboard";
import { dashboardMoney } from "@/server/money-summary";
import { projectOptions } from "@/server/projects";
import { billableThisWeek } from "@/server/time";
import { formatDuration } from "@/lib/timekeeping";

const t = messages.dashboard;

export const metadata: Metadata = { title: t.title };

export default async function DashboardPage() {
  const owner = await requireOwner();
  const now = new Date();
  const [d, options, money, billableSeconds] = await Promise.all([
    loadDashboard(owner.id, now),
    projectOptions(owner.id),
    dashboardMoney(owner.id, todayKey(now)),
    billableThisWeek(owner.id, now),
  ]);

  if (!d.hasClients) {
    const e = messages.empty.dashboard;
    return (
      <div className="mx-auto w-full max-w-6xl space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight">{t.title}</h1>
        <EmptyState
          icon={LayoutDashboard}
          title={e.title}
          body={e.body}
          cta={e.cta}
          href="/clients?new=1"
        />
      </div>
    );
  }

  const urgent = [...d.day.overdue, ...d.day.today].slice(0, 6);
  const kpis = [
    { label: t.openLeads, value: d.kpis.openLeads, href: "/clients", icon: Users },
    { label: t.wonClients, value: d.kpis.wonClients, href: "/clients?view=list", icon: Trophy },
    {
      label: t.activeProjects,
      value: d.kpis.activeProjects,
      href: "/projects",
      icon: FolderKanban,
    },
    {
      label: t.tasksToday,
      value: d.kpis.dueToday,
      href: "/my-day",
      icon: CalendarCheck,
      sub: d.kpis.overdue ? fill(t.overdueTasks, { n: d.kpis.overdue }) : t.noneOverdue,
      alert: d.kpis.overdue > 0,
    },
  ];

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">{t.title}</h1>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpis.map((k) => (
          <Link
            key={k.label}
            href={k.href}
            className="bg-card hover:bg-muted/40 rounded-xl border p-4 transition-colors"
          >
            <div className="text-muted-foreground flex items-center justify-between text-sm">
              {k.label}
              <k.icon className="size-4" aria-hidden />
            </div>
            <div className="mt-2 text-3xl font-semibold tabular-nums">{k.value}</div>
            {k.sub ? (
              <div
                className={cn(
                  "mt-1 text-xs",
                  k.alert ? "font-medium text-red-600 dark:text-red-400" : "text-muted-foreground",
                )}
              >
                {k.sub}
              </div>
            ) : null}
          </Link>
        ))}
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Link
          href="/invoices?status=open"
          className="bg-card hover:bg-muted/40 rounded-xl border p-4 transition-colors"
        >
          <div className="text-muted-foreground flex items-center justify-between text-sm">
            {t.outstanding}
            <FileWarning className="size-4" aria-hidden />
          </div>
          <div className="mt-2 text-2xl font-semibold tabular-nums">
            {money.outstanding.length
              ? money.outstanding.map((o) => (
                  <div key={o.currency}>{formatMoney(BigInt(o.minor), o.currency)}</div>
                ))
              : t.outstandingNone}
          </div>
          {money.outstandingBdtEstimate && money.outstanding.some((o) => o.currency !== "BDT") ? (
            <div className="text-muted-foreground mt-1 text-xs">
              {fill(t.estimate, {
                amount: formatMoney(BigInt(money.outstandingBdtEstimate), "BDT"),
              })}
            </div>
          ) : null}
        </Link>
        <Link
          href={`/payments?month=${money.month}`}
          className="bg-card hover:bg-muted/40 rounded-xl border p-4 transition-colors"
        >
          <div className="text-muted-foreground flex items-center justify-between text-sm">
            {fill(t.receivedMonth, { month: monthLabel(money.month) })}
            <Wallet className="size-4" aria-hidden />
          </div>
          <div className="mt-2 text-2xl font-semibold tabular-nums">
            {money.received.count ? formatMoney(BigInt(money.received.grossBdt), "BDT") : "—"}
          </div>
          <div className="text-muted-foreground mt-1 text-xs">
            {money.received.count
              ? fill(t.receivedNet, { amount: formatMoney(BigInt(money.received.netBdt), "BDT") })
              : t.receivedNone}
          </div>
        </Link>
        <Link
          href="/time"
          className="bg-card hover:bg-muted/40 rounded-xl border p-4 transition-colors"
        >
          <div className="text-muted-foreground flex items-center justify-between text-sm">
            {t.billableWeek}
            <Timer className="size-4" aria-hidden />
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums">
            {billableSeconds ? formatDuration(billableSeconds) : "—"}
          </div>
          <div className="text-muted-foreground mt-1 text-xs">
            {billableSeconds ? t.openTime : t.billableWeekNone}
          </div>
        </Link>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="min-w-0 space-y-6">
          <Panel
            title={t.today}
            action={
              <Button asChild size="sm" variant="outline">
                <Link href="/my-day">{t.openMyDay}</Link>
              </Button>
            }
          >
            {urgent.length ? (
              <TaskList tasks={urgent} projects={options} />
            ) : (
              <p className="text-muted-foreground text-sm">{messages.myDay.nothingOverdue}</p>
            )}
            {money.overdueInvoices.length ? (
              <div className="mt-4 space-y-2">
                <h3 className="text-sm font-medium text-red-700 dark:text-red-300">
                  {t.overdueInvoices}
                </h3>
                <ul className="divide-y rounded-lg border text-sm">
                  {money.overdueInvoices.map((inv) => (
                    <li key={inv.id}>
                      <Link
                        href={`/invoices/${inv.id}`}
                        className="hover:bg-muted/40 flex items-center justify-between gap-3 px-3 py-2"
                      >
                        <span className="min-w-0 truncate">
                          <span className="font-medium">{inv.number}</span> · {inv.clientName}
                        </span>
                        <span className="shrink-0 text-red-700 tabular-nums dark:text-red-300">
                          {fill(t.invoiceDue, {
                            amount: formatMoney(BigInt(inv.due), inv.currency),
                            date: formatDate(inv.dueDate),
                          })}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {d.followUps.length ? (
              <div className="mt-4 space-y-2">
                <h3 className="text-sm font-medium">{t.followUps}</h3>
                <FollowUps items={d.followUps.slice(0, 5)} now={now.getTime()} />
              </div>
            ) : null}
          </Panel>

          <Panel title={t.deadlines}>
            {d.deadlines.length ? (
              <ProjectSummaryList projects={d.deadlines} showClient />
            ) : (
              <p className="text-muted-foreground text-sm">{t.noDeadlines}</p>
            )}
          </Panel>
        </div>

        <div className="min-w-0 space-y-6">
          <Panel title={t.pipeline}>
            <ul className="space-y-3">
              {d.pipeline.map((row) => (
                <li key={row.stage} className="flex items-start justify-between gap-3 text-sm">
                  <div>
                    <Badge tone={STAGE_TONE[row.stage]}>{stageLabel(row.stage)}</Badge>
                    <p className="text-muted-foreground mt-1 text-xs">
                      {fill(t.leadsInStage, { n: row.count })}
                    </p>
                  </div>
                  <div className="text-right font-medium tabular-nums">
                    {row.totals.length
                      ? row.totals.map((x) => (
                          <div key={x.currency}>{formatMoney(BigInt(x.minor), x.currency)}</div>
                        ))
                      : "—"}
                  </div>
                </li>
              ))}
            </ul>
            <p className="text-muted-foreground mt-4 text-xs">{t.pipelineNote}</p>
          </Panel>

          <Panel title={t.recentActivity}>
            <ActivityFeed items={d.activity} empty={t.noActivity} />
          </Panel>
        </div>
      </div>
    </div>
  );
}

function Panel({
  title,
  action,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="bg-card rounded-xl border p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
