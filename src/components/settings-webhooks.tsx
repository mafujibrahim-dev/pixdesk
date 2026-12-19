"use client";

import { Ago } from "@/components/ago";
import { Check, Copy, Plus, Send, Webhook } from "lucide-react";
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
import { Badge, Field } from "@/components/ui/misc";
import { formatDateTime } from "@/lib/format";
import { fill, messages } from "@/lib/i18n";
import { N8N_VERIFY_SNIPPET } from "@/lib/webhook-snippet";
import { WEBHOOK_EVENTS, type WebhookEvent } from "@/lib/webhook-events";
import {
  deleteWebhookAction,
  resendDeliveryAction,
  rollWebhookSecretAction,
  saveWebhookAction,
  setWebhookActiveAction,
  testWebhookAction,
} from "@/server/actions/webhooks";
import type { DeliveryItem, EndpointItem } from "@/server/webhooks";

const t = messages.webhooks;
type Endpoint = EndpointItem & { deliveries: DeliveryItem[] };
type Editing = { id?: string; name: string; url: string; events: string[] } | null;

export function WebhookSettings({
  endpoints,
  ready,
  tickedAt,
  cronUrl,
}: {
  endpoints: Endpoint[];
  ready: boolean;
  tickedAt: Date | null;
  cronUrl: string | null;
}) {
  const [editing, setEditing] = useState<Editing>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const confirm = useConfirm();

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, done?: string) =>
    start(async () => {
      const res = await fn();
      if (!res.ok) return void toast.error(res.error);
      if (done) toast.success(done);
    });

  const test = (id: string) =>
    start(async () => {
      const res = await testWebhookAction(id);
      if (!res.ok) return void toast.error(res.error);
      const r = res.data;
      if (r.status !== null && r.status >= 200 && r.status < 300)
        toast.success(fill(t.testOk, { status: r.status }));
      else toast.error(fill(t.testFailed, { error: r.error ?? "" }));
    });

  const roll = async (x: Endpoint) => {
    if (!(await confirm({ title: t.rollTitle, body: t.rollBody, confirmLabel: t.roll }))) return;
    start(async () => {
      const res = await rollWebhookSecretAction(x.id);
      if (!res.ok) return void toast.error(res.error);
      setSecret(res.data.secret);
    });
  };

  const remove = async (x: Endpoint) => {
    const ok = await confirm({
      title: fill(t.deleteTitle, { name: x.name }),
      body: t.deleteBody,
      confirmLabel: t.delete,
      destructive: true,
    });
    if (ok) run(() => deleteWebhookAction(x.id), t.deleted);
  };

  const blank = { name: "", url: "", events: ["payment.received"] };

  return (
    <div className="space-y-8">
      {!ready ? (
        <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
          {t.noVault}
        </p>
      ) : null}

      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="mr-auto font-semibold">{t.endpointsTitle}</h2>
          <Button size="sm" onClick={() => setEditing(blank)} disabled={!ready}>
            <Plus /> {t.add}
          </Button>
        </div>
        {endpoints.length ? (
          <ul className="space-y-3">
            {endpoints.map((x) => (
              <li key={x.id} className="space-y-3 rounded-xl border p-4" aria-label={x.name}>
                <div className="flex flex-wrap items-center gap-2">
                  <Webhook className="text-muted-foreground size-4" aria-hidden />
                  <span className="font-medium">{x.name}</span>
                  {x.active ? (
                    x.failingSince ? (
                      <Badge tone="red">
                        <Ago date={x.failingSince} template={t.failing} />
                      </Badge>
                    ) : (
                      <Badge tone="green">{t.active}</Badge>
                    )
                  ) : (
                    <Badge tone="slate">{t.paused}</Badge>
                  )}
                  {x.pending ? (
                    <Badge tone="amber">{fill(t.waiting, { n: x.pending })}</Badge>
                  ) : null}
                  {x.failed ? (
                    <Badge tone="red">{fill(t.failedCount, { n: x.failed })}</Badge>
                  ) : null}
                </div>
                <p className="text-muted-foreground font-mono text-xs break-all">{x.url}</p>
                <div className="flex flex-wrap gap-1">
                  {x.events.map((ev) => (
                    <Badge key={ev} tone="violet">
                      {ev}
                    </Badge>
                  ))}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={() => test(x.id)} disabled={pending}>
                    <Send /> {t.test}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setEditing({ id: x.id, name: x.name, url: x.url, events: x.events })
                    }
                  >
                    {t.edit}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => roll(x)} disabled={pending}>
                    {t.roll}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={pending}
                    onClick={() =>
                      run(
                        () => setWebhookActiveAction({ id: x.id, active: !x.active }),
                        x.active ? undefined : t.resumed,
                      )
                    }
                  >
                    {x.active ? t.pause : t.resume}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-destructive"
                    onClick={() => remove(x)}
                    disabled={pending}
                  >
                    {t.delete}
                  </Button>
                </div>
                <Deliveries
                  items={x.deliveries}
                  onResend={(id) => run(() => resendDeliveryAction(id), t.resent)}
                  pending={pending}
                />
              </li>
            ))}
          </ul>
        ) : (
          <div className="space-y-3 rounded-xl border border-dashed p-6 text-center">
            <p className="text-muted-foreground text-sm">{t.empty}</p>
            <Button size="sm" variant="outline" onClick={() => setEditing(blank)} disabled={!ready}>
              {t.emptyCta}
            </Button>
          </div>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="font-semibold">{t.verifyTitle}</h2>
        <p className="text-muted-foreground text-sm">{t.verifyBody}</p>
        <pre className="bg-muted overflow-x-auto rounded-lg p-3 text-xs">{N8N_VERIFY_SNIPPET}</pre>
      </section>

      <section className="space-y-1">
        <h2 className="font-semibold">{t.schedulerTitle}</h2>
        <p className="text-muted-foreground text-sm">
          {t.schedulerBody}{" "}
          {tickedAt ? <Ago date={tickedAt} template={t.schedulerRan} /> : t.schedulerNever}
        </p>
        <p className="text-muted-foreground text-sm">
          {cronUrl ? fill(t.cronOn, { url: cronUrl }) : t.cronOff}
        </p>
      </section>

      <EndpointDialog
        value={editing}
        onClose={() => setEditing(null)}
        onCreated={(s) => {
          setEditing(null);
          setSecret(s);
        }}
      />
      <SecretDialog value={secret} onClose={() => setSecret(null)} />
    </div>
  );
}

function Deliveries({
  items,
  onResend,
  pending,
}: {
  items: DeliveryItem[];
  onResend: (id: string) => void;
  pending: boolean;
}) {
  return (
    <details className="group">
      <summary className="text-muted-foreground cursor-pointer text-xs">{t.log}</summary>
      {items.length ? (
        <ul className="mt-2 divide-y rounded-lg border text-xs">
          {items.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
              <span className="tabular-nums">{formatDateTime(d.createdAt)}</span>
              <span className="font-mono">{d.type}</span>
              <Badge
                tone={d.status === "delivered" ? "green" : d.status === "failed" ? "red" : "amber"}
              >
                {t.statuses[d.status as keyof typeof t.statuses] ?? d.status}
              </Badge>
              <span className="text-muted-foreground">
                {d.lastStatus ? `HTTP ${d.lastStatus}` : (d.lastError ?? "")}
                {" · "}
                {fill(t.attempts, { n: d.attempts })}
                {d.status === "pending" ? (
                  <>
                    {" · "}
                    <Ago date={d.nextAttemptAt} template={t.nextTry} />
                  </>
                ) : null}
              </span>
              {d.canResend && d.status !== "pending" ? (
                <Button
                  size="sm"
                  variant="ghost"
                  className="ml-auto h-6 text-xs"
                  onClick={() => onResend(d.id)}
                  disabled={pending}
                >
                  {t.resend}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground mt-2 text-xs">{t.logEmpty}</p>
      )}
    </details>
  );
}

function EndpointDialog({
  value,
  onClose,
  onCreated,
}: {
  value: Editing;
  onClose: () => void;
  onCreated: (secret: string) => void;
}) {
  return (
    <Dialog open={value !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        {value ? (
          <EndpointForm
            key={value.id ?? "new"}
            value={value}
            onClose={onClose}
            onCreated={onCreated}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function EndpointForm({
  value,
  onClose,
  onCreated,
}: {
  value: NonNullable<Editing>;
  onClose: () => void;
  onCreated: (secret: string) => void;
}) {
  const [v, setV] = useState(value);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const toggle = (ev: WebhookEvent) =>
    setV((x) => ({
      ...x,
      events: x.events.includes(ev) ? x.events.filter((e) => e !== ev) : [...x.events, ev],
    }));
  const submit = () =>
    start(async () => {
      const res = await saveWebhookAction({ ...v, events: v.events as WebhookEvent[] });
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        return void toast.error(res.error);
      }
      if (res.data.secret) {
        toast.success(t.created);
        onCreated(res.data.secret);
      } else {
        toast.success(t.saved);
        onClose();
      }
    });
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <DialogHeader>
        <DialogTitle>{value.id ? t.editTitle : t.addTitle}</DialogTitle>
        <DialogDescription className="sr-only">{t.settingsBody}</DialogDescription>
      </DialogHeader>
      <Field label={t.name} htmlFor="wh-name" error={errors.name}>
        <Input
          id="wh-name"
          value={v.name}
          maxLength={80}
          placeholder={t.namePlaceholder}
          onChange={(e) => setV({ ...v, name: e.target.value })}
        />
      </Field>
      <Field label={t.url} htmlFor="wh-url" error={errors.url}>
        <Input
          id="wh-url"
          value={v.url}
          maxLength={500}
          placeholder={t.urlPlaceholder}
          onChange={(e) => setV({ ...v, url: e.target.value })}
        />
      </Field>
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium">{t.events}</legend>
        <div className="grid gap-1.5 sm:grid-cols-2">
          {WEBHOOK_EVENTS.map((ev) => (
            <label key={ev} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={v.events.includes(ev)} onChange={() => toggle(ev)} />
              {t.eventLabels[ev]}
            </label>
          ))}
        </div>
      </fieldset>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          {messages.common.cancel}
        </Button>
        <Button type="submit" disabled={pending}>
          {t.save}
        </Button>
      </DialogFooter>
    </form>
  );
}

function SecretDialog({ value, onClose }: { value: string | null; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (!value) return;
    await navigator.clipboard.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <Dialog open={value !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t.secretTitle}</DialogTitle>
          <DialogDescription>{t.secretBody}</DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2">
          <code
            className="bg-muted min-w-0 flex-1 rounded-md px-3 py-2 text-xs break-all select-all"
            data-testid="webhook-secret"
          >
            {value}
          </code>
          <Button size="sm" variant="outline" onClick={copy}>
            {copied ? <Check /> : <Copy />} {copied ? t.copied : t.copy}
          </Button>
        </div>
        <DialogFooter>
          <Button onClick={onClose}>{t.done}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
