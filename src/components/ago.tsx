"use client";

import { formatDateTime, relative } from "@/lib/format";
import { fill } from "@/lib/i18n";

/**
 * "Last ran 2 minutes ago" in a client component. The server and the browser render it a moment
 * apart, so the text may differ: that's expected, not a bug, hence suppressHydrationWarning.
 */
export function Ago({ date, template = "{when}" }: { date: Date; template?: string }) {
  return (
    <time dateTime={date.toISOString()} title={formatDateTime(date)} suppressHydrationWarning>
      {fill(template, { when: relative(date) })}
    </time>
  );
}
