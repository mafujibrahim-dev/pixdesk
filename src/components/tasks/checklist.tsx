"use client";

import { Plus, X } from "lucide-react";
import { useOptimistic, useState, useTransition } from "react";
import { toast } from "sonner";
import { useDelete } from "@/components/use-delete";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { messages } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { addChecklistItemAction, toggleChecklistAction } from "@/server/actions/work";

const t = messages.tasks;

export type ChecklistItem = { id: string; text: string; done: boolean };

/** Checklist for a project or a task: tick, add, delete (to Trash). */
export function Checklist({
  items,
  parent,
  compact = false,
}: {
  items: ChecklistItem[];
  parent: { projectId: string } | { taskId: string };
  compact?: boolean;
}) {
  const remove = useDelete();
  const [text, setText] = useState("");
  const [, start] = useTransition();
  const [optimistic, setOptimistic] = useOptimistic(
    items,
    (state, change: { id: string; done: boolean }) =>
      state.map((i) => (i.id === change.id ? { ...i, done: change.done } : i)),
  );

  const toggle = (item: ChecklistItem) =>
    start(async () => {
      setOptimistic({ id: item.id, done: !item.done });
      const res = await toggleChecklistAction({ id: item.id, done: !item.done });
      if (!res.ok) toast.error(res.error);
    });

  const add = () =>
    start(async () => {
      const res = await addChecklistItemAction({
        projectId: "projectId" in parent ? parent.projectId : "",
        taskId: "taskId" in parent ? parent.taskId : "",
        text,
      });
      if (!res.ok) return void toast.error(res.error);
      setText("");
    });

  return (
    <div className={cn("space-y-1", compact && "text-sm")}>
      <ul className="space-y-1">
        {optimistic.map((item) => (
          <li key={item.id} className="group flex items-center gap-2">
            <input
              type="checkbox"
              className="accent-primary size-4 shrink-0"
              checked={item.done}
              onChange={() => toggle(item)}
              aria-label={item.text}
            />
            <span className={cn("flex-1", item.done && "text-muted-foreground line-through")}>
              {item.text}
            </span>
            <Button
              size="icon"
              variant="ghost"
              className="size-6 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
              aria-label={messages.common.delete}
              onClick={() => remove({ type: "checklist", id: item.id, label: item.text })}
            >
              <X className="size-3.5" />
            </Button>
          </li>
        ))}
      </ul>
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) add();
        }}
      >
        <Plus className="text-muted-foreground size-4 shrink-0" aria-hidden />
        <Input
          value={text}
          maxLength={300}
          onChange={(e) => setText(e.target.value)}
          placeholder={t.checklistPlaceholder}
          aria-label={t.checklistAdd}
          className="h-8 border-dashed shadow-none"
        />
      </form>
    </div>
  );
}
