"use client";

import {
  closestCorners,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { toast } from "sonner";
import { Badge, Progress } from "@/components/ui/misc";
import { statusTone } from "@/config/stages";
import { formatDate } from "@/lib/format";
import { perHour } from "@/lib/hourly";
import { fill, messages } from "@/lib/i18n";
import { formatMoney } from "@/lib/money";
import { todayKey } from "@/lib/time";
import { formatDuration } from "@/lib/timekeeping";
import { cn } from "@/lib/utils";
import { moveProjectAction } from "@/server/actions/work";
import type { ProjectRow } from "@/server/projects";
import type { StatusOption } from "./project-form";

const t = messages.projects;
const NONE = "none";

type Columns = Record<string, ProjectRow[]>;

function group(projects: ProjectRow[], columns: string[]): Columns {
  const out: Columns = Object.fromEntries(columns.map((c) => [c, []]));
  for (const p of projects) (out[p.statusId ?? NONE] ??= []).push(p);
  return out;
}

/** Kanban by configurable status. Columns wrap instead of scrolling sideways. */
export function ProjectBoard({
  projects,
  statuses,
}: {
  projects: ProjectRow[];
  statuses: StatusOption[];
}) {
  const hasNone = projects.some((p) => !p.statusId);
  const columns = [...(hasNone ? [NONE] : []), ...statuses.map((s) => s.id)];
  const [cols, setCols] = useState(() => group(projects, columns));
  const [activeId, setActiveId] = useState<string | null>(null);
  useEffect(() => setCols(group(projects, columns)), [projects, statuses]); // eslint-disable-line react-hooks/exhaustive-deps

  const dndId = useId();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const findCol = (id: string) =>
    id in cols ? id : Object.keys(cols).find((c) => cols[c]!.some((p) => p.id === id));
  const active = activeId
    ? Object.values(cols)
        .flat()
        .find((p) => p.id === activeId)
    : null;
  const name = (col: string) => statuses.find((s) => s.id === col)?.name ?? t.noStatus;

  const onDragEnd = async (e: DragEndEvent) => {
    setActiveId(null);
    const id = String(e.active.id);
    const overId = e.over ? String(e.over.id) : null;
    const from = findCol(id);
    const to = overId ? findCol(overId) : undefined;
    if (!from || !to) return;
    const prev = cols;
    const card = prev[from]!.find((p) => p.id === id)!;
    let next: Columns;
    if (from === to) {
      const a = prev[to]!.findIndex((p) => p.id === id);
      const b = overId === to ? prev[to]!.length - 1 : prev[to]!.findIndex((p) => p.id === overId);
      if (a === b || b < 0) return;
      next = { ...prev, [to]: arrayMove(prev[to]!, a, b) };
    } else {
      const target = [...prev[to]!];
      const index =
        overId === to
          ? target.length
          : Math.max(
              0,
              target.findIndex((p) => p.id === overId),
            );
      target.splice(index, 0, { ...card, statusId: to === NONE ? null : to });
      next = { ...prev, [from]: prev[from]!.filter((p) => p.id !== id), [to]: target };
    }
    setCols(next);
    const res = await moveProjectAction({
      id,
      statusId: to === NONE ? "" : to,
      orderedIds: next[to]!.map((p) => p.id),
    });
    if (!res.ok) {
      setCols(prev);
      toast.error(res.error);
      return;
    }
    if (from !== to) toast.success(fill(t.moved, { name: card.title, status: name(to) }));
  };

  return (
    <DndContext
      id={dndId}
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={(e) => setActiveId(String(e.active.id))}
      onDragEnd={onDragEnd}
      onDragCancel={() => setActiveId(null)}
    >
      <div className="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-3">
        {columns.map((col) => (
          <Column
            key={col}
            id={col}
            title={name(col)}
            tone={statusTone(statuses.find((s) => s.id === col)?.color)}
            projects={cols[col] ?? []}
            activeId={activeId}
          />
        ))}
      </div>
      <DragOverlay>{active ? <ProjectCard p={active} dragging /> : null}</DragOverlay>
    </DndContext>
  );
}

function Column({
  id,
  title,
  tone,
  projects,
  activeId,
}: {
  id: string;
  title: string;
  tone: Parameters<typeof Badge>[0]["tone"];
  projects: ProjectRow[];
  activeId: string | null;
}) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <section
      aria-label={title}
      className={cn(
        "bg-muted/40 flex min-h-40 min-w-0 flex-col rounded-xl border p-2",
        isOver && "bg-accent",
      )}
    >
      <header className="flex items-center justify-between px-1 pb-2">
        <Badge tone={tone}>{title}</Badge>
        <span className="text-muted-foreground text-xs tabular-nums">{projects.length}</span>
      </header>
      <SortableContext items={projects.map((p) => p.id)} strategy={verticalListSortingStrategy}>
        <div ref={setNodeRef} className="flex min-h-16 flex-1 flex-col gap-2">
          {projects.map((p) => (
            <SortableProject key={p.id} p={p} hidden={p.id === activeId} />
          ))}
          {projects.length === 0 ? (
            <p className="text-muted-foreground rounded-lg border border-dashed p-4 text-center text-xs">
              {t.emptyColumn}
            </p>
          ) : null}
        </div>
      </SortableContext>
    </section>
  );
}

function SortableProject({ p, hidden }: { p: ProjectRow; hidden: boolean }) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id: p.id });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn("touch-manipulation", hidden && "opacity-40")}
      {...attributes}
      {...listeners}
    >
      <ProjectCard p={p} />
    </div>
  );
}

/** "12h 30m · $40/h": time logged and the effective rate (fixed: value ÷ hours; hourly: the rate). */
function CardRate({ p }: { p: ProjectRow }) {
  const seconds = p.trackedSeconds ?? 0;
  if (!seconds) return null;
  const rate =
    p.pricingType === "hourly"
      ? p.hourlyRateMinor
        ? BigInt(p.hourlyRateMinor)
        : null
      : p.pricingType === "fixed" && p.valueMinor
        ? perHour(BigInt(p.valueMinor), seconds)
        : null;
  return (
    <p className="text-muted-foreground text-xs tabular-nums">
      {formatDuration(seconds)}
      {rate !== null
        ? ` · ${fill(messages.hourly.perHour, { amount: formatMoney(rate, p.currency) })}`
        : null}
    </p>
  );
}

function ProjectCard({ p, dragging }: { p: ProjectRow; dragging?: boolean }) {
  const overdue = !p.statusClosed && p.deadline !== null && p.deadline < todayKey();
  return (
    <div
      className={cn(
        "bg-card space-y-2 rounded-lg border p-3 text-sm shadow-xs",
        dragging && "ring-primary/40 shadow-lg ring-2",
      )}
    >
      <div>
        <Link href={`/projects/${p.id}`} className="font-medium hover:underline" draggable={false}>
          {p.title}
        </Link>
        <p className="text-muted-foreground truncate text-xs">{p.clientName}</p>
      </div>
      <Progress value={p.progress} label={t.progress} />
      <CardRate p={p} />
      <div className="flex items-center justify-between text-xs">
        <span className="text-muted-foreground tabular-nums">{p.progress}%</span>
        {p.deadline ? (
          <span
            className={
              overdue ? "font-medium text-red-600 dark:text-red-400" : "text-muted-foreground"
            }
          >
            {fill(t.deadline, { date: formatDate(p.deadline) })}
          </span>
        ) : null}
      </div>
    </div>
  );
}
