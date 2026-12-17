"use client";

import { ExternalLink, Link2, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { useDelete } from "@/components/use-delete";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { messages } from "@/lib/i18n";
import { addLinkAction } from "@/server/actions/work";

const t = messages.links;

/** Link attachments for a client or a project. */
export function LinksPanel({
  parent,
  links,
}: {
  parent: { clientId: string } | { projectId: string };
  links: { id: string; label: string; url: string }[];
}) {
  const router = useRouter();
  const remove = useDelete();
  const [label, setLabel] = useState("");
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  const submit = () =>
    start(async () => {
      const res = await addLinkAction({
        clientId: "clientId" in parent ? parent.clientId : "",
        projectId: "projectId" in parent ? parent.projectId : "",
        label,
        url,
      });
      if (!res.ok) {
        setError(res.fieldErrors?.url ?? res.error);
        return;
      }
      setLabel("");
      setUrl("");
      setError("");
      toast.success(t.added);
      router.refresh();
    });

  return (
    <div className="space-y-4">
      <form
        className="grid gap-2 sm:grid-cols-[1fr_1.5fr_auto]"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Input
          aria-label={t.label}
          placeholder={t.labelPlaceholder}
          maxLength={120}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
        />
        <Input
          aria-label={t.url}
          placeholder="https://"
          inputMode="url"
          value={url}
          onChange={(e) => {
            setUrl(e.target.value);
            setError("");
          }}
          aria-invalid={Boolean(error)}
        />
        <Button type="submit" variant="outline" disabled={pending || !url.trim()}>
          {t.add}
        </Button>
        {error ? <p className="text-destructive text-xs sm:col-span-3">{error}</p> : null}
      </form>

      {links.length === 0 ? (
        <p className="text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm">
          {t.empty}
        </p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {links.map((l) => (
            <li key={l.id} className="group flex items-center gap-3 px-3 py-2 text-sm">
              <Link2 className="text-muted-foreground size-4 shrink-0" aria-hidden />
              <a
                href={l.url}
                target="_blank"
                rel="noopener noreferrer"
                className="min-w-0 flex-1 hover:underline"
              >
                <span className="font-medium">{l.label}</span>
                <span className="text-muted-foreground ml-2 truncate text-xs">{l.url}</span>
                <ExternalLink className="ml-1 inline size-3" aria-hidden />
              </a>
              <Button
                size="icon"
                variant="ghost"
                className="size-7 opacity-60 group-hover:opacity-100"
                aria-label={messages.common.delete}
                onClick={() => remove({ type: "link", id: l.id, label: l.label })}
              >
                <Trash2 className="size-3.5" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
