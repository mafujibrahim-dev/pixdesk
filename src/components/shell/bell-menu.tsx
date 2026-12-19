"use client";

import {
  AlertTriangle,
  Bell,
  CalendarClock,
  CheckCheck,
  Flag,
  MessageSquare,
  Timer,
  UserPlus,
  UserRound,
  Webhook,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useOptimistic, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { relative } from "@/lib/format";
import { fill, messages } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { markReadAction } from "@/server/actions/shell";
import type { NotificationItem } from "@/server/notifications";

const t = messages.notifications;

export function BellFallback() {
  return (
    <Button variant="ghost" size="icon" aria-label={t.title} disabled>
      <Bell />
    </Button>
  );
}

export function BellMenu({ items, unread }: { items: NotificationItem[]; unread: number }) {
  const router = useRouter();
  const [, start] = useTransition();
  const [view, markLocal] = useOptimistic({ items, unread }, (state, id: string | null) => ({
    items: state.items.map((i) => (id === null || i.id === id ? { ...i, unread: false } : i)),
    unread: id === null ? 0 : state.unread - (state.items.find((i) => i.id === id)?.unread ? 1 : 0),
  }));

  // Navigate straight away; marking read happens alongside, not before.
  const open = (n: NotificationItem) => {
    if (n.link) router.push(n.link);
    if (!n.unread) return;
    start(async () => {
      markLocal(n.id);
      const res = await markReadAction({ id: n.id });
      if (!res.ok) toast.error(res.error);
    });
  };

  const readAll = () =>
    start(async () => {
      markLocal(null);
      const res = await markReadAction({});
      if (!res.ok) toast.error(res.error);
    });

  const label = view.unread ? `${t.title} (${fill(t.unread, { n: view.unread })})` : t.title;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={label} title={label} className="relative">
          <Bell />
          {view.unread ? (
            <span className="absolute top-1 right-1 flex min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] leading-4 font-semibold text-white tabular-nums">
              {view.unread > 9 ? "9+" : view.unread}
            </span>
          ) : null}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80 p-0">
        <div className="flex items-center justify-between px-3 py-2">
          <DropdownMenuLabel className="p-0">{t.title}</DropdownMenuLabel>
          {view.unread ? (
            <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={readAll}>
              <CheckCheck className="size-3.5" /> {t.markAllRead}
            </Button>
          ) : null}
        </div>
        <DropdownMenuSeparator className="m-0" />
        {view.items.length === 0 ? (
          <div className="px-4 py-8 text-center">
            <p className="text-sm font-medium">{t.empty}</p>
            <p className="text-muted-foreground mt-1 text-xs">{t.emptyBody}</p>
          </div>
        ) : (
          <div className="max-h-96 overflow-y-auto py-1">
            {view.items.map((n) => {
              const Icon =
                n.type === "follow_up"
                  ? UserRound
                  : n.type === "task_overdue"
                    ? AlertTriangle
                    : n.type.startsWith("deadline_")
                      ? Flag
                      : n.type === "timer_long"
                        ? Timer
                        : n.type === "webhook_paused"
                          ? Webhook
                          : n.type === "new_lead"
                            ? UserPlus
                            : n.type === "lead_enquiry"
                              ? MessageSquare
                              : CalendarClock;
              return (
                <DropdownMenuItem
                  key={n.id}
                  onSelect={() => open(n)}
                  className={cn("items-start gap-3 px-3 py-2", !n.unread && "opacity-60")}
                >
                  <Icon
                    className={cn(
                      "mt-0.5 size-4 shrink-0",
                      n.type === "task_overdue" ||
                        n.type === "deadline_today" ||
                        n.type === "deadline_overdue" ||
                        n.type === "webhook_paused" ||
                        n.important
                        ? "text-red-600 dark:text-red-400"
                        : "text-muted-foreground",
                    )}
                    aria-hidden
                  />
                  <div className="min-w-0 flex-1">
                    <p className={cn("text-sm", n.unread && "font-medium")}>{n.title}</p>
                    <p className="text-muted-foreground truncate text-xs">
                      {n.important ? (
                        <span className="font-medium text-red-600 dark:text-red-400">
                          {t.important} ·{" "}
                        </span>
                      ) : null}
                      {n.body ? `${n.body} · ` : ""}
                      {relative(n.createdAt)}
                    </p>
                  </div>
                  {n.unread ? (
                    <span className="mt-1.5 size-2 shrink-0 rounded-full bg-blue-600" aria-hidden />
                  ) : null}
                </DropdownMenuItem>
              );
            })}
          </div>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
