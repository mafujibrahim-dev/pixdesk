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
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/misc";
import { STAGE_TONE, STAGES, stageLabel, type Stage } from "@/config/stages";
import { fill, messages } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { moveClientAction } from "@/server/actions/clients";
import type { ClientRow } from "@/server/clients";
import { ClientCard } from "./client-card";
import { LostDialog } from "./lost-dialog";

const t = messages.clients;

type Columns = Record<Stage, ClientRow[]>;

function group(clients: ClientRow[]): Columns {
  const cols = Object.fromEntries(STAGES.map((s) => [s, [] as ClientRow[]])) as Columns;
  for (const c of clients) cols[c.stage].push(c);
  return cols;
}

export function ClientBoard({ clients, showLost }: { clients: ClientRow[]; showLost: boolean }) {
  const router = useRouter();
  const [cols, setCols] = useState<Columns>(() => group(clients));
  const [activeId, setActiveId] = useState<string | null>(null);
  const [pendingLost, setPendingLost] = useState<{
    id: string;
    name: string;
    next: Columns;
    prev: Columns;
  } | null>(null);
  const now = useMemo(() => new Date(), [clients]); // eslint-disable-line react-hooks/exhaustive-deps

  // Server data wins whenever it changes (after refresh or filters).
  useEffect(() => setCols(group(clients)), [clients]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const stages = STAGES.filter((s) => showLost || s !== "lost");
  const findStage = (id: string): Stage | undefined =>
    (STAGES as readonly string[]).includes(id)
      ? (id as Stage)
      : STAGES.find((s) => cols[s].some((c) => c.id === id));

  const active = activeId
    ? Object.values(cols)
        .flat()
        .find((c) => c.id === activeId)
    : null;

  const persist = async (
    id: string,
    stage: Stage,
    next: Columns,
    prev: Columns,
    lostReason = "",
  ) => {
    setCols(next);
    const res = await moveClientAction({
      id,
      stage,
      lostReason,
      orderedIds: next[stage].map((c) => c.id),
    });
    if (!res.ok) {
      setCols(prev);
      toast.error(res.error);
      return;
    }
    const moved = prev[stage].every((c) => c.id !== id);
    if (moved) {
      const name = next[stage].find((c) => c.id === id)?.name ?? "";
      toast.success(fill(t.moved, { name, stage: stageLabel(stage) }));
    }
    router.refresh();
  };

  const onDragStart = (e: DragStartEvent) => setActiveId(String(e.active.id));

  const onDragEnd = (e: DragEndEvent) => {
    setActiveId(null);
    const id = String(e.active.id);
    const overId = e.over ? String(e.over.id) : null;
    if (!overId) return;
    const from = findStage(id);
    const to = findStage(overId);
    if (!from || !to) return;

    const prev = cols;
    const card = prev[from].find((c) => c.id === id);
    if (!card) return;

    let next: Columns;
    if (from === to) {
      const oldIndex = prev[from].findIndex((c) => c.id === id);
      const newIndex =
        overId === to ? prev[to].length - 1 : prev[to].findIndex((c) => c.id === overId);
      if (oldIndex === newIndex || newIndex < 0) return;
      next = { ...prev, [to]: arrayMove(prev[to], oldIndex, newIndex) };
    } else {
      const target = [...prev[to]];
      const index =
        overId === to
          ? target.length
          : Math.max(
              0,
              target.findIndex((c) => c.id === overId),
            );
      target.splice(index, 0, { ...card, stage: to });
      next = { ...prev, [from]: prev[from].filter((c) => c.id !== id), [to]: target };
    }

    if (to === "lost" && from !== "lost") {
      setCols(next);
      setPendingLost({ id, name: card.name, next, prev });
      return;
    }
    void persist(id, to, next, prev);
  };

  return (
    <>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={() => setActiveId(null)}
      >
        <div
          className={cn(
            "grid gap-3 sm:grid-cols-2",
            stages.length === 5 ? "xl:grid-cols-5" : "xl:grid-cols-4",
          )}
        >
          {stages.map((stage) => (
            <Column key={stage} stage={stage} clients={cols[stage]} now={now} activeId={activeId} />
          ))}
        </div>
        <DragOverlay>{active ? <ClientCard c={active} now={now} dragging /> : null}</DragOverlay>
      </DndContext>

      <LostDialog
        open={pendingLost !== null}
        name={pendingLost?.name ?? ""}
        onCancel={() => {
          if (pendingLost) setCols(pendingLost.prev);
          setPendingLost(null);
        }}
        onConfirm={(reason) => {
          if (!pendingLost) return;
          const { id, next, prev } = pendingLost;
          setPendingLost(null);
          const withReason = {
            ...next,
            lost: next.lost.map((c) => (c.id === id ? { ...c, lostReason: reason } : c)),
          };
          void persist(id, "lost", withReason, prev, reason);
        }}
      />
    </>
  );
}

function Column({
  stage,
  clients,
  now,
  activeId,
}: {
  stage: Stage;
  clients: ClientRow[];
  now: Date;
  activeId: string | null;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: stage });
  return (
    <section
      aria-label={stageLabel(stage)}
      className={cn(
        "bg-muted/40 flex min-h-40 min-w-0 flex-col rounded-xl border p-2 transition-colors",
        isOver && "bg-accent",
      )}
    >
      <header className="flex items-center justify-between px-1 pb-2">
        <Badge tone={STAGE_TONE[stage]}>{stageLabel(stage)}</Badge>
        <span className="text-muted-foreground text-xs tabular-nums">{clients.length}</span>
      </header>
      <SortableContext items={clients.map((c) => c.id)} strategy={verticalListSortingStrategy}>
        <div ref={setNodeRef} className="flex min-h-16 flex-1 flex-col gap-2">
          {clients.map((c) => (
            <SortableCard key={c.id} c={c} now={now} hidden={c.id === activeId} />
          ))}
          {clients.length === 0 ? (
            <p className="text-muted-foreground rounded-lg border border-dashed p-4 text-center text-xs">
              {t.emptyColumn}
            </p>
          ) : null}
        </div>
      </SortableContext>
    </section>
  );
}

function SortableCard({ c, now, hidden }: { c: ClientRow; now: Date; hidden: boolean }) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id: c.id });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn("touch-manipulation", hidden && "opacity-40")}
      {...attributes}
      {...listeners}
    >
      <ClientCard c={c} now={now} />
    </div>
  );
}
