import type { Metadata } from "next";
import { AnalyticsView } from "@/components/analytics/analytics-view";
import { requireOwner } from "@/lib/auth/session";
import { addMonths, monthRange } from "@/lib/date-range";
import { messages } from "@/lib/i18n";
import { todayKey } from "@/lib/time";
import { loadAnalytics } from "@/server/analytics";

export const metadata: Metadata = { title: messages.analytics.title };

const isDay = (v: string | undefined): v is string =>
  Boolean(v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)));

export default async function AnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const owner = await requireOwner();
  const sp = await searchParams;
  const today = todayKey();
  // Default: the last 12 months, this one included.
  let from = isDay(sp.from) ? sp.from : monthRange(addMonths(today.slice(0, 7), -11)).from;
  let to = isDay(sp.to) ? sp.to : today;
  if (from > to) [from, to] = [to, from];
  const data = await loadAnalytics(owner.id, from, to);
  return (
    <div className="mx-auto w-full max-w-6xl">
      <AnalyticsView data={data} today={today} />
    </div>
  );
}
