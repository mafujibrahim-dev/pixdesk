"use client";

import { Check, MessageCircle } from "lucide-react";
import Link from "next/link";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/format";
import { fill, messages } from "@/lib/i18n";
import { whatsappLink } from "@/lib/phone";
import { cn } from "@/lib/utils";
import { setFollowUpAction } from "@/server/actions/clients";

export type FollowUp = {
  id: string;
  name: string;
  company: string | null;
  phone: string | null;
  nextFollowUpAt: Date | null;
};

/** Clients to follow up with today. "Clear" removes the follow-up date. */
export function FollowUps({ items, now }: { items: FollowUp[]; now: number }) {
  const [pending, start] = useTransition();
  const clear = (c: FollowUp) =>
    start(async () => {
      const res = await setFollowUpAction({ id: c.id, at: "" });
      if (!res.ok) return void toast.error(res.error);
      toast.success(messages.clientPage.followUpCleared);
    });

  return (
    <ul className="divide-y rounded-lg border">
      {items.map((c) => {
        const late = c.nextFollowUpAt !== null && c.nextFollowUpAt.getTime() < now;
        return (
          <li key={c.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
            <div className="min-w-0 flex-1">
              <Link href={`/clients/${c.id}`} className="font-medium hover:underline">
                {fill(messages.myDay.followUpWith, { name: c.name })}
              </Link>
              <p
                className={cn(
                  "text-xs",
                  late ? "font-medium text-red-600 dark:text-red-400" : "text-muted-foreground",
                )}
              >
                {c.company ? `${c.company} · ` : ""}
                {c.nextFollowUpAt ? formatDateTime(c.nextFollowUpAt) : ""}
              </p>
            </div>
            {c.phone ? (
              <Button asChild size="sm" variant="outline">
                <a href={whatsappLink(c.phone)} target="_blank" rel="noopener noreferrer">
                  <MessageCircle /> {messages.clientPage.whatsapp}
                </a>
              </Button>
            ) : null}
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => clear(c)}>
              <Check /> {messages.clientPage.clearFollowUp}
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
