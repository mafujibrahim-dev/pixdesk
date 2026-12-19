import { formatDateTime, relative } from "@/lib/format";
import { fill, messages } from "@/lib/i18n";
import type { ActivityItem } from "@/server/related";

export function ActivityFeed({ items, empty }: { items: ActivityItem[]; empty: string }) {
  if (!items.length) {
    return (
      <p className="text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm">
        {empty}
      </p>
    );
  }
  return (
    <ul className="space-y-2">
      {items.map((a) => (
        <li key={a.id} className="flex items-baseline justify-between gap-3 text-sm">
          <span className="min-w-0">
            {a.summary}
            {a.source ? (
              <span className="text-muted-foreground text-xs">
                {" "}
                · {fill(messages.activity.via, { source: a.source })}
              </span>
            ) : null}
          </span>
          <time
            className="text-muted-foreground shrink-0 text-xs"
            dateTime={a.createdAt.toISOString()}
            title={formatDateTime(a.createdAt)}
          >
            {relative(a.createdAt)}
          </time>
        </li>
      ))}
    </ul>
  );
}
