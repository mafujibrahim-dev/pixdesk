"use client";

import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { addMonths, monthLabel, monthRange } from "@/lib/date-range";
import { fill, messages } from "@/lib/i18n";
import { formatMoney, MINOR_DIGITS, type Currency } from "@/lib/money";
import { formatDuration, hoursText } from "@/lib/timekeeping";
import { cn } from "@/lib/utils";
import type { AnalyticsData } from "@/server/analytics";

const t = messages.analytics;
type Unit = "bdt" | "rep";

/** Minor units (string) → major units for the chart axis. Display only; sums stay bigint. */
const major = (minor: string, currency: Currency) => Number(minor) / 10 ** MINOR_DIGITS[currency];

/** Short axis label: ৳1.2L style is unfamiliar abroad, so use k / M. */
function compact(value: number, currency: Currency) {
  const sym = formatMoney(0n, currency).replace(/[\d.,\s]/g, "");
  const abs = Math.abs(value);
  // One decimal while it matters (1.1k vs 1.4k), none once the numbers are big.
  const short = (n: number, unit: string) =>
    `${Math.abs(n) >= 10 ? Math.round(n) : Math.round(n * 10) / 10}${unit}`;
  const n =
    abs >= 1e6
      ? short(value / 1e6, "M")
      : abs >= 1e3
        ? short(value / 1e3, "k")
        : `${Math.round(value)}`;
  return `${sym}${n}`;
}

const pct = (x: number | null) => (x === null ? "—" : `${Math.round(x * 100)}%`);

export function AnalyticsView({ data, today }: { data: AnalyticsData; today: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const rep = data.reportingCurrency;
  const [unit, setUnit] = useState<Unit>("bdt");
  const currency: Currency = unit === "bdt" ? "BDT" : rep;
  const d = data[unit];
  const money = (minor: string) => formatMoney(BigInt(minor), currency);
  const [from, setFrom] = useState(data.from);
  const [to, setTo] = useState(data.to);

  const month = today.slice(0, 7);
  const year = today.slice(0, 4);
  const presets: [string, string, string][] = [
    [t.presets.thisMonth, monthRange(month).from, today],
    [t.presets.last3, monthRange(addMonths(month, -2)).from, today],
    [t.presets.last12, monthRange(addMonths(month, -11)).from, today],
    [t.presets.thisYear, `${year}-01-01`, today],
    [t.presets.lastYear, `${Number(year) - 1}-01-01`, `${Number(year) - 1}-12-31`],
  ];
  const go = (f: string, tt: string) => {
    setFrom(f);
    setTo(tt);
    router.replace(`${pathname}?from=${f}&to=${tt}`, { scroll: false });
  };

  const gross = BigInt(d.totals.gross);
  const fees = BigInt(d.totals.platformFee) + BigInt(d.totals.withdrawalFee);
  const feePercent = gross > 0n ? Number((fees * 1000n) / gross) / 10 : 0;

  return (
    <div className="viz space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{t.title}</h1>
        {rep !== "BDT" ? (
          <div role="group" aria-label={t.unit} className="flex rounded-md border p-0.5">
            {(["bdt", "rep"] as const).map((u) => (
              <button
                key={u}
                type="button"
                aria-pressed={unit === u}
                onClick={() => setUnit(u)}
                className={cn(
                  "rounded px-3 py-1 text-sm",
                  unit === u ? "bg-primary text-primary-foreground" : "hover:bg-muted",
                )}
              >
                {u === "bdt" ? "৳ BDT" : rep}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {/* Filters: one row above the charts. */}
      <div className="flex flex-wrap items-end gap-2">
        {presets.map(([label, f, tt]) => (
          <Button
            key={label}
            size="sm"
            variant={data.from === f && data.to === tt ? "default" : "outline"}
            onClick={() => go(f, tt)}
          >
            {label}
          </Button>
        ))}
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (from && to) go(from, to);
          }}
        >
          <label className="grid gap-1 text-xs">
            <span className="text-muted-foreground">{t.from}</span>
            <Input
              type="date"
              value={from}
              max={to}
              onChange={(e) => setFrom(e.target.value)}
              className="h-8"
            />
          </label>
          <label className="grid gap-1 text-xs">
            <span className="text-muted-foreground">{t.to}</span>
            <Input
              type="date"
              value={to}
              min={from}
              onChange={(e) => setTo(e.target.value)}
              className="h-8"
            />
          </label>
          <Button size="sm" type="submit" variant="outline">
            {t.apply}
          </Button>
        </form>
      </div>
      <p className="text-muted-foreground text-xs">{t.note}</p>

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile
          label={t.tiles.gross}
          value={money(d.totals.gross)}
          hint={data.count === 1 ? t.tiles.paymentsOne : fill(t.tiles.payments, { n: data.count })}
        />
        <Tile label={t.tiles.net} value={money(d.totals.net)} />
        <Tile
          label={t.tiles.fees}
          value={money(fees.toString())}
          hint={gross > 0n ? fill(t.tiles.feesHint, { percent: `${feePercent}%` }) : undefined}
        />
        <Tile
          label={t.tiles.profit}
          value={money(d.totals.profit)}
          hint={fill(t.tiles.profitHint, { expenses: money(d.totals.expenses) })}
          alert={BigInt(d.totals.profit) < 0n}
        />
      </dl>

      <Panel title={t.revenue}>
        {data.count ? (
          <>
            <div className="h-72" role="img" aria-label={t.revenue}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={d.months.map((m) => ({
                    label: monthLabel(m.month),
                    gross: major(m.gross, currency),
                    net: major(m.net, currency),
                  }))}
                  barGap={2}
                  barCategoryGap="20%"
                  margin={{ top: 8, right: 8, bottom: 0, left: 8 }}
                >
                  <CartesianGrid vertical={false} stroke="var(--border)" />
                  <XAxis
                    dataKey="label"
                    tickLine={false}
                    axisLine={false}
                    tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
                    interval="preserveStartEnd"
                  />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    width={64}
                    tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
                    tickFormatter={(v: number) => compact(v, currency)}
                  />
                  <Tooltip
                    cursor={{ fill: "var(--muted)", opacity: 0.6 }}
                    content={<MoneyTooltip currency={currency} />}
                  />
                  <Legend
                    verticalAlign="top"
                    align="right"
                    height={28}
                    iconType="square"
                    formatter={(v: string) => <span className="text-foreground text-xs">{v}</span>}
                  />
                  <Bar
                    dataKey="gross"
                    name={t.gross}
                    fill="var(--series-1)"
                    maxBarSize={24}
                    radius={[4, 4, 0, 0]}
                  />
                  <Bar
                    dataKey="net"
                    name={t.net}
                    fill="var(--series-2)"
                    maxBarSize={24}
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <details className="mt-3 text-sm">
              <summary className="text-muted-foreground cursor-pointer text-xs">
                {t.showTable}
              </summary>
              <table className="mt-2 w-full text-sm">
                <thead className="text-muted-foreground text-left">
                  <tr>
                    <th className="py-1 font-medium">{t.month}</th>
                    <th className="py-1 text-right font-medium">{t.gross}</th>
                    <th className="py-1 text-right font-medium">{t.net}</th>
                  </tr>
                </thead>
                <tbody className="divide-y tabular-nums">
                  {d.months.map((m) => (
                    <tr key={m.month}>
                      <td className="py-1">{monthLabel(m.month)}</td>
                      <td className="py-1 text-right">{money(m.gross)}</td>
                      <td className="py-1 text-right">{money(m.net)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          </>
        ) : (
          <p className="text-muted-foreground text-sm">{t.nothing}</p>
        )}
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <RankPanel title={t.byPlatform} rows={d.byPlatform} currency={currency} />
        <RankPanel title={t.fees} rows={d.fees} currency={currency} />
        <RankPanel title={t.byClient} rows={d.byClient} currency={currency} />
        <RankPanel title={t.byService} rows={d.byService} currency={currency} />
        <RankPanel title={t.lifetime} rows={d.lifetime} currency={currency} />

        <Panel title={t.retention}>
          <p className="text-muted-foreground mb-3 text-xs">
            {fill(t.retentionHint, {
              previous: `${formatDay(data.previous.from)} – ${formatDay(data.previous.to)}`,
            })}
          </p>
          <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <Stat label={t.retentionRate} value={pct(data.retention.rate)} />
            <Stat label={t.retained} value={String(data.retention.retained)} />
            <Stat label={t.churned} value={String(data.retention.churned)} />
            <Stat label={t.newClients} value={String(data.retention.new)} />
          </dl>
        </Panel>
      </div>

      <Panel title={t.conversion}>
        <p className="text-muted-foreground mb-3 text-xs">{t.conversionHint}</p>
        {data.conversion.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-sm">
              <thead className="text-muted-foreground text-left">
                <tr>
                  <th className="py-1.5 font-medium">{t.source}</th>
                  <th className="py-1.5 text-right font-medium">{t.leads}</th>
                  <th className="py-1.5 text-right font-medium">{t.won}</th>
                  <th className="py-1.5 text-right font-medium">{t.lost}</th>
                  <th className="py-1.5 text-right font-medium">{t.winRate}</th>
                  <th className="py-1.5 text-right font-medium">{t.daysToClose}</th>
                </tr>
              </thead>
              <tbody className="divide-y tabular-nums">
                {data.conversion.map((r) => (
                  <tr key={r.source}>
                    <td className="py-1.5">{r.source}</td>
                    <td className="py-1.5 text-right">{r.leads}</td>
                    <td className="py-1.5 text-right">{r.won}</td>
                    <td className="py-1.5 text-right">{r.lost}</td>
                    <td className="py-1.5 text-right">{pct(r.winRate)}</td>
                    <td className="py-1.5 text-right">{r.avgDaysToClose ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-muted-foreground text-sm">{t.nothing}</p>
        )}
      </Panel>

      <div className="grid gap-3 lg:grid-cols-2">
        <RankPanel
          title={t.hourlyByClient}
          hint={t.hourlyHint}
          rows={d.hourlyByClient}
          currency={currency}
          perHour
          empty={t.noTime}
        />
        <RankPanel
          title={t.hourlyByService}
          hint={t.hourlyHint}
          rows={d.hourlyByService}
          currency={currency}
          perHour
          empty={t.noTime}
        />
      </div>
      <Capacity c={data.capacity} />
    </div>
  );
}

function formatDay(day: string) {
  const [y, m, dd] = day.split("-");
  return `${Number(dd)} ${monthLabel(`${y}-${m}`)}`;
}

/** Horizontal bars, one series, value at the tip. */
function RankPanel({
  title,
  rows,
  currency,
  perHour,
  hint,
  empty,
}: {
  title: string;
  rows: { key: string; value: string; seconds?: number }[];
  currency: Currency;
  /** Values are rates: shown as "৳2,400/h · 12.50 h". */
  perHour?: boolean;
  hint?: string;
  empty?: string;
}) {
  const data = rows.map((r) => {
    const amount = formatMoney(BigInt(r.value), currency);
    return {
      name: r.key,
      value: major(r.value, currency),
      label: perHour
        ? `${fill(t.perHour, { amount })} · ${fill(t.hoursNote, { hours: hoursText(r.seconds ?? 0) })}`
        : amount,
    };
  });
  return (
    <Panel title={title} hint={hint}>
      {data.length ? (
        <div style={{ height: Math.max(80, data.length * 36 + 16) }} role="img" aria-label={title}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={data}
              layout="vertical"
              margin={{ top: 0, right: perHour ? 210 : 96, bottom: 0, left: 0 }}
            >
              <XAxis type="number" hide />
              <YAxis
                type="category"
                dataKey="name"
                width={130}
                tickLine={false}
                axisLine={false}
                tick={{ fill: "var(--foreground)", fontSize: 12 }}
              />
              <Tooltip
                cursor={{ fill: "var(--muted)", opacity: 0.6 }}
                content={<MoneyTooltip currency={currency} perHour={perHour} />}
              />
              <Bar
                dataKey="value"
                name={title}
                fill="var(--series-1)"
                maxBarSize={20}
                radius={[0, 4, 4, 0]}
              >
                <LabelList dataKey="label" content={BarEndLabel} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <p className="text-muted-foreground text-sm">{empty ?? t.nothing}</p>
      )}
    </Panel>
  );
}

/** Value at the bar's tip, on one line (Recharts' own label wraps to the bar's width). */
function BarEndLabel(props: {
  x?: number | string;
  y?: number | string;
  width?: number | string;
  height?: number | string;
  value?: unknown;
}) {
  const x = Number(props.x ?? 0) + Number(props.width ?? 0) + 6;
  const y = Number(props.y ?? 0) + Number(props.height ?? 0) / 2;
  return (
    <text x={x} y={y} dominantBaseline="central" fill="var(--foreground)" fontSize={12}>
      {String(props.value ?? "")}
    </text>
  );
}

/** Hours logged this month against the hours available: a meter, labelled in words too. */
function Capacity({
  c,
}: {
  c: {
    month: string;
    logged: number;
    billable: number;
    available: number;
    availableSoFar: number;
    minutesPerDay: number;
  };
}) {
  const pctOf = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
  const used = Math.min(100, pctOf(c.logged, c.available));
  const billable = Math.min(used, pctOf(c.billable, c.available));
  const soFarMark = Math.min(100, pctOf(c.availableSoFar, c.available));
  return (
    <Panel
      title={fill(t.capacity, { month: monthLabel(c.month) })}
      hint={fill(t.capacityHint, { hours: hoursText(c.minutesPerDay * 60) })}
    >
      <p className="text-lg font-semibold tabular-nums">
        {fill(t.capacityLogged, {
          logged: formatDuration(c.logged),
          available: formatDuration(c.available),
        })}
      </p>
      <div
        className="bg-muted relative mt-3 h-3 overflow-hidden rounded-full"
        role="meter"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={used}
        aria-label={fill(t.capacity, { month: monthLabel(c.month) })}
      >
        <div
          className="absolute inset-y-0 left-0 bg-[var(--series-1)] opacity-45"
          style={{ width: `${used}%` }}
        />
        <div
          className="absolute inset-y-0 left-0 rounded-r-full bg-[var(--series-1)]"
          style={{ width: `${billable}%` }}
        />
        <div
          className="bg-foreground absolute inset-y-0 w-0.5"
          style={{ left: `${soFarMark}%` }}
          aria-hidden
        />
      </div>
      <p className="text-muted-foreground mt-2 text-sm">
        {fill(t.capacityBillable, { billable: formatDuration(c.billable) })} ·{" "}
        {fill(t.capacitySoFar, {
          pct: `${pctOf(c.logged, c.availableSoFar)}%`,
          soFar: formatDuration(c.availableSoFar),
        })}
      </p>
    </Panel>
  );
}

function MoneyTooltip({
  active,
  payload,
  label,
  currency,
  perHour,
}: {
  active?: boolean;
  payload?: { name?: string; value?: number; color?: string; payload?: { name?: string } }[];
  label?: string;
  currency: Currency;
  perHour?: boolean;
}) {
  if (!active || !payload?.length) return null;
  const title = label ?? payload[0]?.payload?.name;
  return (
    <div className="bg-popover text-popover-foreground rounded-md border px-3 py-2 text-xs shadow-md">
      {title ? <p className="mb-1 font-medium">{title}</p> : null}
      {payload.map((p) => (
        <p key={p.name} className="flex items-center gap-2 tabular-nums">
          <span className="size-2.5 rounded-sm" style={{ background: p.color }} aria-hidden />
          <span className="text-muted-foreground">{p.name}</span>
          <span className="ml-auto pl-3">
            {(() => {
              const amount = formatMoney(
                BigInt(Math.round((p.value ?? 0) * 10 ** MINOR_DIGITS[currency])),
                currency,
              );
              return perHour ? fill(t.perHour, { amount }) : amount;
            })()}
          </span>
        </p>
      ))}
    </div>
  );
}

function Panel({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="bg-card min-w-0 rounded-xl border p-4">
      <h2 className={cn("font-semibold", hint ? "mb-0.5" : "mb-3")}>{title}</h2>
      {hint ? <p className="text-muted-foreground mb-3 text-xs">{hint}</p> : null}
      {children}
    </section>
  );
}

function Tile({
  label,
  value,
  hint,
  alert,
}: {
  label: string;
  value: string;
  hint?: string;
  alert?: boolean;
}) {
  return (
    <div className="bg-card rounded-xl border p-4">
      <dt className="text-muted-foreground text-sm">{label}</dt>
      <dd
        className={cn(
          "mt-1 text-2xl font-semibold tabular-nums",
          alert && "text-red-700 dark:text-red-300",
        )}
      >
        {value}
      </dd>
      {hint ? <dd className="text-muted-foreground mt-0.5 text-xs">{hint}</dd> : null}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="text-xl font-semibold tabular-nums">{value}</dd>
    </div>
  );
}
