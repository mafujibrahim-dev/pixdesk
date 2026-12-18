"use client";

import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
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
import {
  CalendarClock,
  GripVertical,
  ListChecks,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  Repeat,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useOptimistic, useState, useTransition } from "react";
import { toast } from "sonner";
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
import { PRIORITY_TONE } from "@/config/stages";
import { formatDateTime, formatTime } from "@/lib/format";
import { fill, messages } from "@/lib/i18n";
import { localDateKey, todayKey } from "@/lib/time";
import { cn } from "@/lib/utils";
import { pinTaskAction, reorderTasksAction, setTaskStatusAction } from "@/server/actions/work";
import type { TaskRow } from "@/server/tasks";
import { Checklist, type ChecklistItem } from "./checklist";
import { TimerTaskButton } from "@/components/time/timer-task-button";
import { TaskFormDialog, type ProjectOption } from "./task-form";

const t = messages.tasks;

export function DueLabel({ dueAt, done }: { dueAt: Date | null; done?: boolean }) {
  if (!dueAt) return null;
  const today = todayKey();
  const key = localDateKey(dueAt);
  const overdue = !done && dueAt.getTime() < Date.now();
  const isToday = key === today;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-xs whitespace-nowrap",
        overdue
          ? "font-medium text-red-600 dark:text-red-400"
          : isToday
            ? "text-amber-700 dark:text-amber-300"
            : "text-muted-foreground",
      )}
    >
      <CalendarClock className="size-3" aria-hidden />
      {overdue ? `${t.overdue} · ` : ""}
      {isToday ? fill(t.dueToday, { time: formatTime(dueAt) }) : formatDateTime(dueAt)}
    </span>
  );
}

export function TaskList({
  tasks,
  projects,
  checklists = {},
  sortable = false,
  showProject = true,
  defaultProjectId,
}: {
  tasks: TaskRow[];
  projects: ProjectOption[];
  checklists?: Record<string, ChecklistItem[]>;
  sortable?: boolean;
  showProject?: boolean;
  defaultProjectId?: string;
}) {
  const [order, setOrder] = useState(tasks);
  const [editing, setEditing] = useState<TaskRow | null>(null);
  useEffect(() => setOrder(tasks), [tasks]);

  const dndId = useId();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const onDragEnd = async (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const from = order.findIndex((x) => x.id === e.active.id);
    const to = order.findIndex((x) => x.id === e.over!.id);
    const prev = order;
    const next = arrayMove(order, from, to);
    setOrder(next);
    const res = await reorderTasksAction({ orderedIds: next.map((x) => x.id) });
    if (!res.ok) {
      setOrder(prev);
      toast.error(res.error);
    }
  };

  const items = order.map((task) => (
    <TaskItem
      key={task.id}
      task={task}
      checklist={checklists[task.id] ?? []}
      showProject={showProject}
      sortable={sortable}
      onEdit={() => setEditing(task)}
    />
  ));

  return (
    <>
      <ul className="divide-y rounded-lg border">
        {sortable ? (
          <DndContext
            id={dndId}
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={onDragEnd}
          >
            <SortableContext items={order.map((x) => x.id)} strategy={verticalListSortingStrategy}>
              {items}
            </SortableContext>
          </DndContext>
        ) : (
          items
        )}
      </ul>
      <TaskFormDialog
        open={editing !== null}
        onOpenChange={(o) => !o && setEditing(null)}
        task={editing}
        projects={projects}
        defaultProjectId={defaultProjectId}
      />
    </>
  );
}

function TaskItem({
  task,
  checklist,
  showProject,
  sortable,
  onEdit,
}: {
  task: TaskRow;
  checklist: ChecklistItem[];
  showProject: boolean;
  sortable: boolean;
  onEdit: () => void;
}) {
  const remove = useDelete();
  const [open, setOpen] = useState(false);
  const [, start] = useTransition();
  const [status, setStatus] = useOptimistic(task.status);
  const done = status === "done";
  const pinned = task.myDayOn === todayKey();

  const sort = useSortable({ id: task.id, disabled: !sortable });

  const toggleDone = () =>
    start(async () => {
      const next = done ? "todo" : "done";
      setStatus(next);
      const res = await setTaskStatusAction({ id: task.id, status: next });
      if (!res.ok) return void toast.error(res.error);
      if (next === "done") {
        toast.success(fill(t.done, { title: task.title }), {
          action: {
            label: messages.common.undo,
            onClick: async () => {
              await setTaskStatusAction({
                id: task.id,
                status: task.status === "done" ? "todo" : task.status,
              });
            },
          },
        });
      }
    });

  const togglePin = () =>
    start(async () => {
      const res = await pinTaskAction({ id: task.id, pinned: !pinned });
      if (!res.ok) return void toast.error(res.error);
      toast.success(pinned ? t.unpinned : t.pinned);
    });

  return (
    <li
      ref={sort.setNodeRef}
      style={{ transform: CSS.Transform.toString(sort.transform), transition: sort.transition }}
      className={cn("bg-card group px-3 py-2", sort.isDragging && "relative z-10 shadow-md")}
    >
      <div className="flex items-start gap-2">
        {sortable ? (
          <button
            type="button"
            className="text-muted-foreground mt-0.5 cursor-grab touch-none opacity-40 group-hover:opacity-100"
            aria-label={t.dragHandle}
            {...sort.attributes}
            {...sort.listeners}
          >
            <GripVertical className="size-4" />
          </button>
        ) : null}
        <input
          type="checkbox"
          className="accent-primary mt-0.5 size-4 shrink-0"
          checked={done}
          onChange={toggleDone}
          aria-label={fill(done ? t.markOpen : t.markDone, { title: task.title })}
        />
        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={onEdit}
            className={cn(
              "text-left text-sm hover:underline",
              done && "text-muted-foreground line-through",
            )}
          >
            {task.title}
          </button>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1">
            {task.priority === "high" || task.priority === "urgent" ? (
              <Badge tone={PRIORITY_TONE[task.priority]}>{t.priorities[task.priority]}</Badge>
            ) : null}
            <DueLabel dueAt={task.dueAt} done={done} />
            {task.isRecurring ? (
              <Repeat className="text-muted-foreground size-3" aria-label={t.repeat} />
            ) : null}
            {pinned ? <Pin className="text-muted-foreground size-3" aria-label={t.pinned} /> : null}
            {task.checklistTotal ? (
              <button
                type="button"
                onClick={() => setOpen((o) => !o)}
                aria-expanded={open}
                className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs"
              >
                <ListChecks className="size-3" />
                {fill(t.checklistCount, { done: task.checklistDone, total: task.checklistTotal })}
              </button>
            ) : null}
            {showProject ? (
              task.projectId ? (
                <Link
                  href={`/projects/${task.projectId}`}
                  className="text-muted-foreground truncate text-xs hover:underline"
                >
                  {task.projectTitle} · {task.clientName}
                </Link>
              ) : (
                <span className="text-muted-foreground text-xs">{t.personal}</span>
              )
            ) : null}
          </div>
        </div>
        {done ? null : (
          <TimerTaskButton taskId={task.id} projectId={task.projectId} title={task.title} />
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              size="icon"
              variant="ghost"
              className="size-7"
              aria-label={messages.common.more}
            >
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={onEdit}>
              <Pencil /> {messages.common.edit}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={togglePin}>
              {pinned ? <PinOff /> : <Pin />} {pinned ? t.unpin : t.pinToday}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setOpen((o) => !o)}>
              <ListChecks /> {messages.projects.checklist}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              destructive
              onSelect={() => remove({ type: "task", id: task.id, label: task.title })}
            >
              <Trash2 /> {messages.common.delete}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {open ? (
        <div className="mt-2 ml-6 border-l pl-3">
          <Checklist items={checklist} parent={{ taskId: task.id }} compact />
        </div>
      ) : null}
    </li>
  );
}
