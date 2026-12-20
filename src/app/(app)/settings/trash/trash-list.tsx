"use client";

import { RotateCcw, Trash2 } from "lucide-react";
import Link from "next/link";
import { useTransition } from "react";
import { toast } from "sonner";
import { Ago } from "@/components/ago";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Badge } from "@/components/ui/misc";
import { truncate } from "@/lib/activity-summary";
import { formatDate } from "@/lib/format";
import { fill, messages } from "@/lib/i18n";
import { purgeItem, restoreItem } from "@/server/actions/trash";
import type { EntityType } from "@/server/core";

const t = messages.trash;

type Item = {
  type: EntityType;
  id: string;
  label: string;
  deletedAt: string;
  includes: Partial<Record<EntityType, number>>;
};

export function TrashList({ items, days }: { items: Item[]; days: number }) {
  const confirm = useConfirm();
  const [pending, start] = useTransition();

  if (items.length === 0) {
    return (
      <div className="rounded-xl border border-dashed px-6 py-16 text-center">
        <Trash2 className="text-muted-foreground mx-auto mb-3 size-8" aria-hidden />
        <p className="font-medium">{t.empty}</p>
        <p className="text-muted-foreground mt-1 text-sm">{t.emptyBody}</p>
        <Button asChild variant="outline" className="mt-6">
          <Link href="/clients">{t.emptyCta}</Link>
        </Button>
      </div>
    );
  }

  const onRestore = (item: Item) =>
    start(async () => {
      const r = await restoreItem({ type: item.type, id: item.id });
      if (r.ok) toast.success(fill(t.restored, { label: truncate(item.label) }));
      else toast.error(r.error);
    });

  const onPurge = async (item: Item) => {
    const ok = await confirm({
      title: fill(t.purgeTitle, { label: truncate(item.label) }),
      body: t.purgeBody,
      confirmLabel: t.purge,
      destructive: true,
    });
    if (!ok) return;
    start(async () => {
      const r = await purgeItem({ type: item.type, id: item.id });
      if (r.ok) toast.success(t.purged);
      else toast.error(r.error);
    });
  };

  return (
    <ul className="divide-y rounded-xl border">
      {items.map((item) => {
        const deletedAt = new Date(item.deletedAt);
        const goneOn = new Date(deletedAt.getTime() + days * 86_400_000);
        const extras = Object.entries(item.includes)
          .map(([k, n]) => `${n} ${messages.activity.kindsPlural[k as EntityType]}`)
          .join(", ");
        return (
          <li key={item.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <Badge tone="slate">{messages.activity.kinds[item.type]}</Badge>
                <span className="truncate font-medium">{truncate(item.label, 80)}</span>
              </div>
              <p className="text-muted-foreground mt-1 text-xs">
                {/* Seconds-precise ("5 seconds ago"): <Ago> keeps the server and browser text apart. */}
                <Ago date={deletedAt} template={t.deletedWhen} /> ·{" "}
                {fill(t.goneOn, { date: formatDate(goneOn) })}
                {extras ? ` · ${fill(t.includes, { items: extras })}` : ""}
              </p>
            </div>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={pending}
                onClick={() => onRestore(item)}
              >
                <RotateCcw /> {t.restore}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="text-destructive"
                disabled={pending}
                onClick={() => onPurge(item)}
              >
                <Trash2 /> {t.purge}
              </Button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
