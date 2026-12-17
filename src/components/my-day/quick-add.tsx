"use client";

import { Plus } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { messages } from "@/lib/i18n";
import { quickAddTaskAction } from "@/server/actions/work";

const t = messages.myDay;

/** One-line task capture: due today 17:00 (Dhaka) and pinned to My Day. */
export function QuickAdd({ autoFocus = false }: { autoFocus?: boolean }) {
  const [title, setTitle] = useState("");
  const [pending, start] = useTransition();
  const ref = useRef<HTMLInputElement>(null);

  const submit = () =>
    start(async () => {
      const res = await quickAddTaskAction({ title, due: "today" });
      if (!res.ok) return void toast.error(res.fieldErrors?.title ?? res.error);
      setTitle("");
      toast.success(messages.tasks.created);
      ref.current?.focus();
    });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (title.trim()) submit();
      }}
    >
      <div className="relative">
        <Plus
          className="text-muted-foreground absolute top-1/2 left-3 size-4 -translate-y-1/2"
          aria-hidden
        />
        <Input
          id="quick-add"
          autoFocus={autoFocus}
          ref={ref}
          value={title}
          maxLength={200}
          disabled={pending}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={t.quickAdd}
          aria-label={t.quickAdd}
          aria-describedby="quick-add-hint"
          className="h-11 pl-9 text-base"
        />
      </div>
      <p id="quick-add-hint" className="text-muted-foreground mt-1 text-xs">
        {t.quickAddHint}
      </p>
    </form>
  );
}
