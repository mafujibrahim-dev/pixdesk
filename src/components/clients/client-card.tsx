import { CalendarClock } from "lucide-react";
import Link from "next/link";
import { LocalTime } from "@/components/local-time";
import { Badge } from "@/components/ui/misc";
import { flag } from "@/lib/countries";
import { formatDateTime } from "@/lib/format";
import { fill, messages } from "@/lib/i18n";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { ClientRow } from "@/server/clients";

const t = messages.clients;

export function ExpectedValue({ c }: { c: Pick<ClientRow, "expectedMinor" | "expectedCurrency"> }) {
  if (!c.expectedMinor || !c.expectedCurrency) return null;
  return (
    <span className="text-xs">
      <span className="font-medium tabular-nums">
        {formatMoney(BigInt(c.expectedMinor), c.expectedCurrency)}
      </span>{" "}
      <span className="text-muted-foreground">{t.expected}</span>
    </span>
  );
}

export function FollowUp({ at, now }: { at: Date | null; now: Date }) {
  if (!at) return null;
  const overdue = at.getTime() < now.getTime();
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-xs",
        overdue ? "font-medium text-red-600 dark:text-red-400" : "text-muted-foreground",
      )}
      title={overdue ? t.followUpOverdue : t.followUp}
    >
      <CalendarClock className="size-3" aria-hidden />
      {formatDateTime(at)}
    </span>
  );
}

/** Pipeline card. The whole card links to the client page. */
export function ClientCard({ c, now, dragging }: { c: ClientRow; now: Date; dragging?: boolean }) {
  return (
    <div
      className={cn(
        "bg-card rounded-lg border p-3 text-sm shadow-xs transition-shadow",
        dragging ? "ring-primary/40 shadow-lg ring-2" : "hover:shadow-sm",
      )}
    >
      <Link
        href={`/clients/${c.id}`}
        className="block font-medium hover:underline focus-visible:underline"
        draggable={false}
      >
        {flag(c.country)} {c.name}
      </Link>
      {c.company && c.company !== c.name ? (
        <p className="text-muted-foreground truncate text-xs">{c.company}</p>
      ) : null}
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        <ExpectedValue c={c} />
        <FollowUp at={c.nextFollowUpAt} now={now} />
        <LocalTime tz={c.timezone} />
      </div>
      {c.stage === "lost" && c.lostReason ? (
        <p className="text-muted-foreground mt-1 line-clamp-2 text-xs italic">{c.lostReason}</p>
      ) : null}
      {c.tags.length || c.activeProjects ? (
        <div className="mt-2 flex flex-wrap gap-1">
          {c.activeProjects ? (
            <Badge tone="outline">{fill(t.activeProjects, { n: c.activeProjects })}</Badge>
          ) : null}
          {c.tags.slice(0, 3).map((tag) => (
            <Badge key={tag}>{tag}</Badge>
          ))}
        </div>
      ) : null}
    </div>
  );
}
