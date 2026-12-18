"use client";

import { Trash2 } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { useDelete } from "@/components/use-delete";
import { Button } from "@/components/ui/button";
import { Badge, Select, Textarea } from "@/components/ui/misc";
import { truncate } from "@/lib/activity-summary";
import { formatDateTime } from "@/lib/format";
import { messages } from "@/lib/i18n";
import { addUpdateAction } from "@/server/actions/work";
import { RevisionDialog } from "./revisions-panel";

const t = messages.projects;
type UpdateType = keyof typeof t.updateTypes;
const TONE = { update: "slate", client_feedback: "blue", revision_request: "amber" } as const;

export function UpdatesPanel({
  projectId,
  updates,
  today,
}: {
  projectId: string;
  updates: { id: string; body: string; type: UpdateType; createdAt: Date }[];
  today: string;
}) {
  /** A revision request just posted: offer to log it as a revision too. */
  const [asRevision, setAsRevision] = useState<string | null>(null);
  const remove = useDelete();
  const [body, setBody] = useState("");
  const [type, setType] = useState<UpdateType>("update");
  const [pending, start] = useTransition();

  const submit = () =>
    start(async () => {
      const res = await addUpdateAction({ projectId, body, type });
      if (!res.ok) return void toast.error(res.fieldErrors?.body ?? res.error);
      setBody("");
      if (type === "revision_request") {
        const text = body.trim();
        toast.success(t.updateAdded, {
          duration: 10_000,
          action: { label: messages.revisions.logFromUpdate, onClick: () => setAsRevision(text) },
        });
      } else {
        toast.success(t.updateAdded);
      }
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
        <Textarea
          rows={3}
          maxLength={4000}
          value={body}
          placeholder={t.updatePlaceholder}
          aria-label={t.addUpdate}
          onChange={(e) => setBody(e.target.value)}
        />
        <div className="flex items-center justify-end gap-2">
          <Select
            className="h-8 w-auto"
            value={type}
            onChange={(e) => setType(e.target.value as UpdateType)}
            aria-label={t.updates}
          >
            {(Object.keys(t.updateTypes) as UpdateType[]).map((k) => (
              <option key={k} value={k}>
                {t.updateTypes[k]}
              </option>
            ))}
          </Select>
          <Button type="submit" size="sm" disabled={pending || !body.trim()}>
            {t.addUpdate}
          </Button>
        </div>
      </form>
      {updates.length === 0 ? (
        <p className="text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm">
          {t.noUpdates}
        </p>
      ) : (
        <ol className="space-y-3">
          {updates.map((u) => (
            <li key={u.id} className="group rounded-lg border p-3">
              <div className="flex items-center gap-2">
                <Badge tone={TONE[u.type]}>{t.updateTypes[u.type]}</Badge>
                <time className="text-muted-foreground text-xs">{formatDateTime(u.createdAt)}</time>
                <Button
                  size="icon"
                  variant="ghost"
                  className="ml-auto size-7 opacity-60 group-hover:opacity-100"
                  aria-label={messages.common.delete}
                  onClick={() => remove({ type: "update", id: u.id, label: truncate(u.body, 40) })}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
              <p className="mt-2 text-sm whitespace-pre-wrap">{u.body}</p>
            </li>
          ))}
        </ol>
      )}
      <RevisionDialog
        open={asRevision !== null}
        onOpenChange={(o) => !o && setAsRevision(null)}
        projectId={projectId}
        initialDescription={asRevision ?? ""}
        today={today}
      />
    </div>
  );
}
