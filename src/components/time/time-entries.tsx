"use client";

import { MoreHorizontal, Pencil, Square, Trash2 } from "lucide-react";
import Link from "next/link";
import { useTransition } from "react";
import { useDelete } from "@/components/use-delete";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/ui/misc";
import { formatTime } from "@/lib/format";
import { fill, messages } from "@/lib/i18n";
import { formatDuration } from "@/lib/timekeeping";
import type { TimeRow } from "@/server/time";
import { stopRunningTimer, useElapsed } from "./timer-store";

const t = messages.time;

/** One time entry: when, how long, what on, billed or not. */
export function TimeEntryItem({
  entry: e,
  showProject = true,
  onEdit,
}: {
  entry: TimeRow;
  showProject?: boolean;
  onEdit: () => void;
}) {
  const remove = useDelete();
  const [pending, start] = useTransition();
  const elapsed = useElapsed(e.running ? e.startedAt : null);
  const seconds = e.running ? elapsed : e.seconds;
  const what = [e.taskTitle, showProject ? e.projectTitle : null].filter(Boolean).join(" · ");
  const label = `${formatDuration(seconds)} · ${e.projectTitle ?? t.personal}`;

  return (
    <li className="flex items-start gap-3 px-3 py-2">
      <div className="text-muted-foreground w-24 shrink-0 pt-0.5 font-mono text-xs tabular-nums">
        {formatTime(new Date(e.startedAt))}–{e.endedAt ? formatTime(new Date(e.endedAt)) : "…"}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm">
          {what || (showProject ? t.personal : t.noTask)}
          {showProject && e.clientName ? (
            <span className="text-muted-foreground"> · {e.clientName}</span>
          ) : null}
        </p>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
          {e.note ? <span className="text-muted-foreground truncate text-xs">{e.note}</span> : null}
          {e.running ? <Badge tone="blue">{t.runningNow}</Badge> : null}
          {e.invoiceId ? (
            <Link href={`/invoices/${e.invoiceId}`}>
              <Badge tone="green">{fill(t.billedOn, { number: e.invoiceNumber ?? "" })}</Badge>
            </Link>
          ) : !e.billable ? (
            <Badge>{t.nonBillable}</Badge>
          ) : null}
        </div>
      </div>
      <div className="w-16 shrink-0 pt-0.5 text-right font-mono text-sm tabular-nums">
        {formatDuration(seconds)}
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="icon"
            variant="ghost"
            className="size-7"
            aria-label={`${messages.common.more}: ${label}`}
          >
            <MoreHorizontal className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {e.running ? (
            <DropdownMenuItem
              disabled={pending}
              onSelect={() => start(async () => void (await stopRunningTimer()))}
            >
              <Square /> {t.stop}
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onSelect={onEdit} disabled={Boolean(e.invoiceId)}>
              <Pencil /> {messages.common.edit}
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            destructive
            disabled={Boolean(e.invoiceId)}
            onSelect={() => remove({ type: "time", id: e.id, label })}
          >
            <Trash2 /> {messages.common.delete}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}
