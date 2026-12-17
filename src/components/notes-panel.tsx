"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { useDelete } from "@/components/use-delete";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/misc";
import { truncate } from "@/lib/activity-summary";
import { formatDateTime } from "@/lib/format";
import { messages } from "@/lib/i18n";
import { addNoteAction } from "@/server/actions/work";

const t = messages.clientPage;

export function NotesPanel({
  clientId,
  notes,
}: {
  clientId: string;
  notes: { id: string; body: string; createdAt: Date }[];
}) {
  const router = useRouter();
  const remove = useDelete();
  const [body, setBody] = useState("");
  const [pending, start] = useTransition();

  const submit = () =>
    start(async () => {
      const res = await addNoteAction({ clientId, body });
      if (!res.ok) return void toast.error(res.fieldErrors?.body ?? res.error);
      setBody("");
      toast.success(t.noteAdded);
      router.refresh();
    });

  return (
    <div className="space-y-4">
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label htmlFor="note-body" className="sr-only">
          {t.noteLabel}
        </label>
        <Textarea
          id="note-body"
          rows={3}
          maxLength={4000}
          value={body}
          placeholder={t.notePlaceholder}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit();
          }}
        />
        <div className="flex justify-end">
          <Button type="submit" size="sm" disabled={pending || !body.trim()}>
            {t.addNote}
          </Button>
        </div>
      </form>

      {notes.length === 0 ? (
        <p className="text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm">
          {t.noNotes}
        </p>
      ) : (
        <ol className="relative space-y-4 border-l pl-5">
          {notes.map((n) => (
            <li key={n.id} className="group relative">
              <span
                className="bg-primary absolute top-1.5 -left-[25px] size-2.5 rounded-full"
                aria-hidden
              />
              <div className="flex items-start justify-between gap-2">
                <time className="text-muted-foreground text-xs">{formatDateTime(n.createdAt)}</time>
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-7 opacity-60 group-hover:opacity-100"
                  aria-label={messages.common.delete}
                  onClick={() => remove({ type: "note", id: n.id, label: truncate(n.body, 40) })}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
              <p className="text-sm whitespace-pre-wrap">{n.body}</p>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
