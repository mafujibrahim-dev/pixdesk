"use client";

import { ArrowDown, ArrowUp, ChevronsUpDown, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/ui/misc";
import { STAGE_TONE, STAGES, stageLabel, type Stage } from "@/config/stages";
import { countryName, flag } from "@/lib/countries";
import { fill, messages } from "@/lib/i18n";
import { bulkDeleteClientsAction, bulkStageAction } from "@/server/actions/clients";
import { restoreItem } from "@/server/actions/trash";
import type { ClientRow } from "@/server/clients";
import { ExpectedValue, FollowUp } from "./client-card";
import { LostDialog } from "./lost-dialog";

const t = messages.clients;

type SortKey = "name" | "stage" | "leadSource" | "country" | "nextFollowUpAt" | "createdAt";

const sorters: Record<SortKey, (a: ClientRow, b: ClientRow) => number> = {
  name: (a, b) => a.name.localeCompare(b.name),
  stage: (a, b) => STAGES.indexOf(a.stage) - STAGES.indexOf(b.stage),
  leadSource: (a, b) => (a.leadSource ?? "~").localeCompare(b.leadSource ?? "~"),
  country: (a, b) => countryName(a.country || "~").localeCompare(countryName(b.country || "~")),
  nextFollowUpAt: (a, b) =>
    (a.nextFollowUpAt?.getTime() ?? Infinity) - (b.nextFollowUpAt?.getTime() ?? Infinity),
  createdAt: (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
};

export function ClientList({ clients }: { clients: ClientRow[] }) {
  const router = useRouter();
  const confirm = useConfirm();
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "name", dir: 1 });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [lostFor, setLostFor] = useState<string[] | null>(null);
  const [pending, start] = useTransition();
  const now = useMemo(() => new Date(), [clients]); // eslint-disable-line react-hooks/exhaustive-deps

  const rows = useMemo(
    () => [...clients].sort((a, b) => sorters[sort.key](a, b) * sort.dir),
    [clients, sort],
  );
  const visibleSelected = rows.filter((r) => selected.has(r.id)).map((r) => r.id);
  const allChecked = rows.length > 0 && visibleSelected.length === rows.length;

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const setStage = (stage: Stage, lostReason = "", ids = visibleSelected) =>
    start(async () => {
      const res = await bulkStageAction({ ids, stage, lostReason });
      if (!res.ok) return void toast.error(res.error);
      toast.success(
        fill(t.moved, { name: fill(t.selected, { n: ids.length }), stage: stageLabel(stage) }),
      );
      setSelected(new Set());
      router.refresh();
    });

  const remove = async () => {
    const ids = visibleSelected;
    const ok = await confirm({
      title: fill(t.deleteManyTitle, { n: ids.length }),
      body: t.deleteManyBody,
      confirmLabel: messages.common.delete,
      destructive: true,
    });
    if (!ok) return;
    start(async () => {
      const res = await bulkDeleteClientsAction({ ids });
      if (!res.ok) return void toast.error(res.error);
      setSelected(new Set());
      router.refresh();
      toast(fill(t.movedMany, { n: ids.length }), {
        duration: 8000,
        action: {
          label: messages.common.undo,
          onClick: async () => {
            for (const id of ids) await restoreItem({ type: "client", id });
            toast.success(fill(t.restoredMany, { n: ids.length }));
            router.refresh();
          },
        },
      });
    });
  };

  const header = (key: SortKey, label: string, className = "") => (
    <th scope="col" className={`px-3 py-2 text-left font-medium ${className}`}>
      <button
        type="button"
        className="hover:text-foreground inline-flex items-center gap-1"
        onClick={() => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : 1 }))}
        aria-label={fill(t.sortBy, { field: label })}
      >
        {label}
        {sort.key === key ? (
          sort.dir === 1 ? (
            <ArrowUp className="size-3" />
          ) : (
            <ArrowDown className="size-3" />
          )
        ) : (
          <ChevronsUpDown className="size-3 opacity-40" />
        )}
      </button>
    </th>
  );

  return (
    <div className="space-y-3">
      {visibleSelected.length ? (
        <div className="bg-muted/60 flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-sm">
          <span className="font-medium">{fill(t.selected, { n: visibleSelected.length })}</span>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="outline" disabled={pending}>
                {t.setStage}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              {STAGES.map((s) => (
                <DropdownMenuItem
                  key={s}
                  onSelect={() => (s === "lost" ? setLostFor(visibleSelected) : setStage(s))}
                >
                  {stageLabel(s)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            size="sm"
            variant="ghost"
            className="text-destructive"
            disabled={pending}
            onClick={remove}
          >
            <Trash2 /> {t.deleteSelected}
          </Button>
        </div>
      ) : null}

      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="bg-muted/50 text-muted-foreground text-xs">
            <tr>
              <th scope="col" className="w-10 px-3 py-2">
                <input
                  type="checkbox"
                  aria-label={t.selectAll}
                  checked={allChecked}
                  onChange={() =>
                    setSelected(allChecked ? new Set() : new Set(rows.map((r) => r.id)))
                  }
                  className="accent-primary size-4"
                />
              </th>
              {header("name", t.fields.name)}
              {header("stage", t.fields.stage)}
              {header("leadSource", t.fields.leadSource)}
              {header("country", t.fields.country)}
              {header("nextFollowUpAt", t.followUp)}
              <th scope="col" className="px-3 py-2 text-left font-medium">
                {t.fields.expectedValue}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((c) => (
              <tr
                key={c.id}
                className="hover:bg-muted/30"
                data-selected={selected.has(c.id) || undefined}
              >
                <td className="px-3 py-2">
                  <input
                    type="checkbox"
                    aria-label={fill(t.selectRow, { name: c.name })}
                    checked={selected.has(c.id)}
                    onChange={() => toggle(c.id)}
                    className="accent-primary size-4"
                  />
                </td>
                <td className="max-w-64 px-3 py-2">
                  <Link href={`/clients/${c.id}`} className="font-medium hover:underline">
                    {c.name}
                  </Link>
                  {c.company && c.company !== c.name ? (
                    <p className="text-muted-foreground truncate text-xs">{c.company}</p>
                  ) : null}
                </td>
                <td className="px-3 py-2">
                  <Badge tone={STAGE_TONE[c.stage]}>{stageLabel(c.stage)}</Badge>
                </td>
                <td className="text-muted-foreground px-3 py-2">{c.leadSource ?? "—"}</td>
                <td className="px-3 py-2 whitespace-nowrap">
                  {c.country ? `${flag(c.country)} ${countryName(c.country)}` : "—"}
                </td>
                <td className="px-3 py-2 whitespace-nowrap">
                  <FollowUp at={c.nextFollowUpAt} now={now} />
                </td>
                <td className="px-3 py-2 whitespace-nowrap">
                  <ExpectedValue c={c} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <LostDialog
        open={lostFor !== null}
        name={lostFor ? fill(t.selected, { n: lostFor.length }) : ""}
        onCancel={() => setLostFor(null)}
        onConfirm={(reason) => {
          const ids = lostFor ?? [];
          setLostFor(null);
          setStage("lost", reason, ids);
        }}
      />
    </div>
  );
}
