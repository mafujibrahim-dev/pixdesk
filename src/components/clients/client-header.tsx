"use client";

import { Globe, Mail, MessageCircle, Pencil, Phone, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { LocalTime } from "@/components/local-time";
import { useDelete } from "@/components/use-delete";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/misc";
import { STAGE_TONE, stageLabel } from "@/config/stages";
import { flag } from "@/lib/countries";
import { toLocalInput } from "@/lib/format";
import { fill, messages } from "@/lib/i18n";
import { whatsappLink } from "@/lib/phone";
import { setFollowUpAction } from "@/server/actions/clients";
import type { ClientRow } from "@/server/clients";
import { ClientFormDialog } from "./client-form";

const t = messages.clientPage;

export function ClientHeader({
  client,
  leadSources,
}: {
  client: ClientRow;
  leadSources: { id: string; name: string }[];
}) {
  const router = useRouter();
  const remove = useDelete();
  const [editing, setEditing] = useState(false);
  const [follow, setFollow] = useState(toLocalInput(client.nextFollowUpAt));
  const [pending, start] = useTransition();
  const overdue = client.nextFollowUpAt && client.nextFollowUpAt.getTime() < Date.now();

  const saveFollowUp = (at: string) =>
    start(async () => {
      const res = await setFollowUpAction({ id: client.id, at });
      if (!res.ok) return void toast.error(res.error);
      setFollow(at);
      toast.success(at ? t.followUpSaved : t.followUpCleared);
      router.refresh();
    });

  return (
    <header className="space-y-4">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">
              {flag(client.country)} {client.name}
            </h1>
            <Badge tone={STAGE_TONE[client.stage]}>{stageLabel(client.stage)}</Badge>
          </div>
          <div className="text-muted-foreground mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            {client.company ? <span>{client.company}</span> : null}
            <LocalTime tz={client.timezone} className="text-sm" />
          </div>
          {client.stage === "lost" && client.lostReason ? (
            <p className="text-muted-foreground mt-1 text-sm italic">
              {fill(t.lostBecause, { reason: client.lostReason })}
            </p>
          ) : null}
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
            <Pencil /> {messages.common.edit}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="text-destructive"
            onClick={() =>
              remove(
                { type: "client", id: client.id, label: client.name },
                { onDeleted: () => router.push("/clients") },
              )
            }
          >
            <Trash2 /> {messages.common.delete}
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {client.phone ? (
          <>
            <Button asChild size="sm" className="bg-emerald-600 text-white hover:bg-emerald-600/90">
              <a href={whatsappLink(client.phone)} target="_blank" rel="noopener noreferrer">
                <MessageCircle /> {t.whatsapp}
              </a>
            </Button>
            <Button asChild size="sm" variant="outline">
              <a href={`tel:${client.phone}`}>
                <Phone /> {t.call}
              </a>
            </Button>
          </>
        ) : null}
        {client.email ? (
          <Button asChild size="sm" variant="outline">
            <a href={`mailto:${client.email}`}>
              <Mail /> {t.email}
            </a>
          </Button>
        ) : null}
        {client.website ? (
          <Button asChild size="sm" variant="outline">
            <a href={client.website} target="_blank" rel="noopener noreferrer">
              <Globe /> {t.website}
            </a>
          </Button>
        ) : null}

        <form
          className="ml-auto flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            saveFollowUp(follow);
          }}
        >
          <label
            htmlFor="follow-up"
            className={
              overdue
                ? "text-sm font-medium text-red-600 dark:text-red-400"
                : "text-muted-foreground text-sm"
            }
          >
            {t.followUp}
          </label>
          <Input
            id="follow-up"
            type="datetime-local"
            className="h-8 w-auto"
            value={follow}
            onChange={(e) => setFollow(e.target.value)}
          />
          <Button type="submit" size="sm" variant="outline" disabled={pending}>
            {t.setFollowUp}
          </Button>
          {client.nextFollowUpAt ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={pending}
              onClick={() => saveFollowUp("")}
            >
              {t.clearFollowUp}
            </Button>
          ) : null}
        </form>
      </div>

      <ClientFormDialog
        open={editing}
        onOpenChange={setEditing}
        client={client}
        leadSources={leadSources}
      />
    </header>
  );
}
