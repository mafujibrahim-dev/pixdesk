"use client";

import { Ago } from "@/components/ago";
import { CalendarDays, Check, Copy, Inbox, Plus } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Field, Select } from "@/components/ui/misc";
import { formatDate } from "@/lib/format";
import { fill, messages } from "@/lib/i18n";
import { createInboundLinkAction, revokeInboundLinkAction } from "@/server/actions/inbox";
import type { InboundLinkItem } from "@/server/inbox";

const t = messages.inbox;
type Purpose = "lead" | "calendar";

export function IntegrationSettings({
  links,
  sources,
}: {
  links: InboundLinkItem[];
  sources: { id: string; name: string }[];
}) {
  const [creating, setCreating] = useState<Purpose | null>(null);
  const [shown, setShown] = useState<{ purpose: Purpose; url: string } | null>(null);
  const [pending, start] = useTransition();
  const confirm = useConfirm();

  const revoke = async (x: InboundLinkItem) => {
    const ok = await confirm({
      title: fill(t.revokeTitle, { name: x.name }),
      body: t.revokeBody,
      confirmLabel: t.revoke,
      destructive: true,
    });
    if (!ok) return;
    start(async () => {
      const res = await revokeInboundLinkAction(x.id);
      if (!res.ok) return void toast.error(res.error);
      toast.success(t.revoked);
    });
  };

  const section = (purpose: Purpose) => {
    const items = links.filter((x) => x.purpose === purpose);
    const Icon = purpose === "lead" ? Inbox : CalendarDays;
    return (
      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="mr-auto font-semibold">
            {purpose === "lead" ? t.leadTitle : t.calendarTitle}
          </h2>
          <Button size="sm" onClick={() => setCreating(purpose)}>
            <Plus /> {purpose === "lead" ? t.addLead : t.addCalendar}
          </Button>
        </div>
        <p className="text-muted-foreground text-sm">
          {purpose === "lead" ? t.leadBody : t.calendarBody}
        </p>
        {items.length ? (
          <ul className="divide-y rounded-xl border">
            {items.map((x) => (
              <li
                key={x.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-sm"
              >
                <Icon className="text-muted-foreground size-4" aria-hidden />
                <span className="font-medium">{x.name}</span>
                <code className="text-muted-foreground text-xs">{x.prefix}…</code>
                {x.leadSource ? (
                  <span className="text-muted-foreground text-xs">→ {x.leadSource}</span>
                ) : null}
                <span className="text-muted-foreground basis-full text-xs sm:basis-auto">
                  {fill(t.createdOn, { date: formatDate(x.createdAt) })} ·{" "}
                  {x.lastUsedAt ? <Ago date={x.lastUsedAt} template={t.lastUsed} /> : t.neverUsed}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-destructive ml-auto h-7"
                  disabled={pending}
                  onClick={() => revoke(x)}
                >
                  {t.revoke}
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="space-y-3 rounded-xl border border-dashed p-6 text-center">
            <p className="text-muted-foreground text-sm">
              {purpose === "lead" ? t.emptyLead : t.emptyCalendar}
            </p>
            <Button size="sm" variant="outline" onClick={() => setCreating(purpose)}>
              {purpose === "lead" ? t.emptyLeadCta : t.emptyCalendarCta}
            </Button>
          </div>
        )}
      </section>
    );
  };

  return (
    <div className="space-y-8">
      {section("lead")}
      {section("calendar")}
      <NewLinkDialog
        purpose={creating}
        sources={sources}
        onClose={() => setCreating(null)}
        onCreated={(purpose, url) => {
          setCreating(null);
          setShown({ purpose, url });
        }}
      />
      <ShownOnce value={shown} onClose={() => setShown(null)} />
    </div>
  );
}

function NewLinkDialog({
  purpose,
  sources,
  onClose,
  onCreated,
}: {
  purpose: Purpose | null;
  sources: { id: string; name: string }[];
  onClose: () => void;
  onCreated: (purpose: Purpose, url: string) => void;
}) {
  const [name, setName] = useState("");
  const [sourceId, setSourceId] = useState(
    sources.find((s) => s.name.toLowerCase() === "website")?.id ?? "",
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const submit = () =>
    start(async () => {
      if (!purpose) return;
      const res = await createInboundLinkAction({ purpose, name, leadSourceId: sourceId });
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        return void toast.error(res.error);
      }
      setName("");
      setErrors({});
      onCreated(purpose, res.data.url);
    });
  return (
    <Dialog open={purpose !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <DialogHeader>
            <DialogTitle>
              {purpose === "lead" ? t.newLeadLinkTitle : t.newCalendarTitle}
            </DialogTitle>
            <DialogDescription className="sr-only">{t.settingsBody}</DialogDescription>
          </DialogHeader>
          <Field label={t.name} htmlFor="link-name" error={errors.name}>
            <Input
              id="link-name"
              value={name}
              maxLength={80}
              placeholder={purpose === "lead" ? t.leadNamePlaceholder : t.calendarNamePlaceholder}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          {purpose === "lead" ? (
            <Field label={t.leadSource} htmlFor="link-source">
              <Select
                id="link-source"
                value={sourceId}
                onChange={(e) => setSourceId(e.target.value)}
              >
                <option value="">{t.noSource}</option>
                {sources.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {messages.common.cancel}
            </Button>
            <Button type="submit" disabled={pending}>
              {t.create}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function formFor(url: string) {
  return `<form action="${url}" method="POST">
  <input name="name" placeholder="Your name" required>
  <input name="email" type="email" placeholder="Email" required>
  <input name="phone" placeholder="Phone / WhatsApp">
  <input name="company" placeholder="Company or store">
  <textarea name="message" placeholder="What do you need help with?"></textarea>
  <input name="_hp" tabindex="-1" autocomplete="off" style="display:none">
  <input type="hidden" name="_redirect" value="https://pixgads.com/thank-you">
  <button type="submit">Send</button>
</form>`;
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      size="sm"
      variant="outline"
      type="button"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }}
    >
      {copied ? <Check /> : <Copy />} {copied ? t.copied : t.copy}
    </Button>
  );
}

function ShownOnce({
  value,
  onClose,
}: {
  value: { purpose: Purpose; url: string } | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={value !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t.shownOnceTitle}</DialogTitle>
          <DialogDescription>{t.shownOnceBody}</DialogDescription>
        </DialogHeader>
        {value ? (
          <div className="grid gap-4">
            <div className="flex items-center gap-2">
              <code
                className="bg-muted min-w-0 flex-1 rounded-md px-3 py-2 text-xs break-all select-all"
                data-testid="inbound-link"
              >
                {value.url}
              </code>
              <CopyButton text={value.url} />
            </div>
            {value.purpose === "lead" ? (
              <>
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <p className="mr-auto text-sm font-medium">{t.formSnippet}</p>
                    <CopyButton text={formFor(value.url)} />
                  </div>
                  <p className="text-muted-foreground text-xs">{t.formSnippetBody}</p>
                  <pre className="bg-muted max-h-48 overflow-auto rounded-lg p-3 text-xs">
                    {formFor(value.url)}
                  </pre>
                </div>
                <p className="text-muted-foreground text-xs">{t.jsonHint}</p>
              </>
            ) : null}
          </div>
        ) : null}
        <DialogFooter>
          <Button onClick={onClose}>{t.done}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
