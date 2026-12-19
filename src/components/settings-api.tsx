"use client";

import { Ago } from "@/components/ago";
import { Check, Copy, KeyRound, Plus } from "lucide-react";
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
import { Badge, Field, Select } from "@/components/ui/misc";
import { API_RESOURCES, type ApiResource } from "@/lib/api-scopes";
import { API_ROUTES } from "@/lib/api-routes";
import { formatDate } from "@/lib/format";
import { fill, messages } from "@/lib/i18n";
import {
  createApiKeyAction,
  removeApiKeyAction,
  revokeApiKeyAction,
} from "@/server/actions/api-keys";
import type { ApiKeyItem } from "@/server/api-keys";

const t = messages.api;
type Level = "none" | "read" | "write";
const EXPIRY = ["never", "30", "90", "365"] as const;

export function ApiSettings({ keys, baseUrl }: { keys: ApiKeyItem[]; baseUrl: string }) {
  const [creating, setCreating] = useState(false);
  const [shown, setShown] = useState<string | null>(null);
  const confirm = useConfirm();
  const [pending, start] = useTransition();

  const revoke = async (k: ApiKeyItem) => {
    const ok = await confirm({
      title: fill(t.revokeTitle, { name: k.name }),
      body: t.revokeBody,
      confirmLabel: t.revoke,
      destructive: true,
    });
    if (!ok) return;
    start(async () => {
      const res = await revokeApiKeyAction(k.id);
      if (!res.ok) return void toast.error(res.error);
      toast.success(t.revoked);
    });
  };

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="mr-auto font-semibold">{t.keysTitle}</h2>
          <Button size="sm" onClick={() => setCreating(true)}>
            <Plus /> {t.newKey}
          </Button>
        </div>
        <p className="text-muted-foreground text-sm">{t.keysBody}</p>
        {keys.length ? (
          <ul className="divide-y rounded-xl border">
            {keys.map((k) => (
              <li
                key={k.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-3 text-sm"
              >
                <KeyRound className="text-muted-foreground size-4 shrink-0" aria-hidden />
                <span className="font-medium">{k.name}</span>
                <code className="text-muted-foreground text-xs">{k.prefix}…</code>
                <Badge tone={k.state === "active" ? "green" : "slate"}>{t.states[k.state]}</Badge>
                <span className="text-muted-foreground basis-full text-xs sm:basis-auto">
                  {fill(t.createdOn, { date: formatDate(k.createdAt) })}
                  {k.expiresAt
                    ? ` · ${fill(t.expiresOn, { date: formatDate(k.expiresAt) })}`
                    : ""}{" "}
                  · {k.lastUsedAt ? <Ago date={k.lastUsedAt} template={t.lastUsed} /> : t.neverUsed}
                </span>
                <span className="flex basis-full flex-wrap gap-1">
                  {k.scopes.map((s) => (
                    <Badge key={s} tone="slate">
                      {s}
                    </Badge>
                  ))}
                </span>
                {k.state === "active" ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-destructive ml-auto h-7"
                    disabled={pending}
                    onClick={() => revoke(k)}
                  >
                    {t.revoke}
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="ml-auto h-7"
                    disabled={pending}
                    onClick={() =>
                      start(async () => {
                        const res = await removeApiKeyAction(k.id);
                        if (!res.ok) toast.error(res.error);
                      })
                    }
                  >
                    {t.remove}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <div className="space-y-3 rounded-xl border border-dashed p-6 text-center">
            <p className="text-muted-foreground text-sm">{t.empty}</p>
            <Button size="sm" variant="outline" onClick={() => setCreating(true)}>
              {t.emptyCta}
            </Button>
          </div>
        )}
      </section>

      <Docs baseUrl={baseUrl} />

      <NewKeyDialog
        open={creating}
        onOpenChange={setCreating}
        onCreated={(key) => {
          setCreating(false);
          setShown(key);
        }}
      />
      <ShownOnce value={shown} onClose={() => setShown(null)} />
    </div>
  );
}

function NewKeyDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (key: string) => void;
}) {
  const [name, setName] = useState("");
  const [levels, setLevels] = useState<Record<ApiResource, Level>>({
    clients: "none",
    projects: "none",
    tasks: "none",
    payments: "none",
    invoices: "none",
  });
  const [expiry, setExpiry] = useState<(typeof EXPIRY)[number]>("never");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();

  const submit = () =>
    start(async () => {
      const scopes = API_RESOURCES.filter((r) => levels[r] !== "none").map(
        (r) => `${r}:${levels[r]}`,
      );
      const res = await createApiKeyAction({
        name,
        scopes,
        expiresInDays: expiry === "never" ? null : (Number(expiry) as 30 | 90 | 365),
      });
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        return void toast.error(res.error);
      }
      setName("");
      setErrors({});
      toast.success(t.created);
      onCreated(res.data.key);
    });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t.newKeyTitle}</DialogTitle>
            <DialogDescription>{t.newKeyHint}</DialogDescription>
          </DialogHeader>
          <Field label={t.name} htmlFor="api-key-name" error={errors.name}>
            <Input
              id="api-key-name"
              value={name}
              maxLength={60}
              placeholder={t.namePlaceholder}
              onChange={(e) => setName(e.target.value)}
              autoFocus
            />
          </Field>
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">{t.scopes}</legend>
            {API_RESOURCES.map((r) => (
              <div key={r} className="flex items-center gap-3 text-sm">
                <span className="w-24">{t.resources[r]}</span>
                <div className="flex gap-1" role="radiogroup" aria-label={t.resources[r]}>
                  {(["none", "read", "write"] as const).map((level) => (
                    <label
                      key={level}
                      className="has-[:checked]:bg-primary has-[:checked]:text-primary-foreground cursor-pointer rounded-md border px-2.5 py-1 text-xs"
                    >
                      <input
                        type="radio"
                        className="sr-only"
                        name={`scope-${r}`}
                        checked={levels[r] === level}
                        onChange={() => setLevels((x) => ({ ...x, [r]: level }))}
                      />
                      {level === "none"
                        ? t.scopeNone
                        : level === "read"
                          ? t.scopeRead
                          : t.scopeWrite}
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </fieldset>
          <Field label={t.expires} htmlFor="api-key-expiry">
            <Select
              id="api-key-expiry"
              value={expiry}
              onChange={(e) => setExpiry(e.target.value as (typeof EXPIRY)[number])}
            >
              {EXPIRY.map((x) => (
                <option key={x} value={x}>
                  {t.expiry[x]}
                </option>
              ))}
            </Select>
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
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

function ShownOnce({ value, onClose }: { value: string | null; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (!value) return;
    await navigator.clipboard.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <Dialog
      open={value !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t.shownOnceTitle}</DialogTitle>
          <DialogDescription>{t.shownOnceBody}</DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2">
          <code
            className="bg-muted min-w-0 flex-1 rounded-md px-3 py-2 text-xs break-all select-all"
            data-testid="new-api-key"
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

const METHOD_TONE = { GET: "green", POST: "violet", PATCH: "amber", DELETE: "red" } as const;

function Docs({ baseUrl }: { baseUrl: string }) {
  const curl = [
    `curl -X POST ${baseUrl}/tasks \\`,
    `  -H "Authorization: Bearer $PIXDESK_KEY" \\`,
    `  -H "Content-Type: application/json" \\`,
    `  -d '{"title":"Send thank-you message","dueAt":"2026-12-20","priority":"high"}'`,
  ].join("\n");
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="mr-auto font-semibold">{t.docsTitle}</h2>
        <Button asChild size="sm" variant="outline">
          <a href={`${baseUrl}/openapi.json`} target="_blank" rel="noreferrer">
            {t.openapi}
          </a>
        </Button>
      </div>
      <p className="text-muted-foreground text-sm">{fill(t.docsBody, { base: baseUrl })}</p>
      <pre className="bg-muted overflow-x-auto rounded-lg p-3 text-xs">{curl}</pre>
      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full text-sm">
          <thead className="text-muted-foreground bg-muted/40 text-left text-xs">
            <tr>
              <th className="px-3 py-2 font-medium" />
              <th className="px-3 py-2 font-medium" />
              <th className="px-3 py-2 font-medium">{t.scopeCol}</th>
              <th className="px-3 py-2 font-medium" />
            </tr>
          </thead>
          <tbody className="divide-y">
            {API_ROUTES.map((r) => (
              <tr key={`${r.method} ${r.path}`} className="align-top">
                <td className="px-3 py-2">
                  <Badge tone={METHOD_TONE[r.method]}>{r.method}</Badge>
                </td>
                <td className="px-3 py-2 font-mono text-xs whitespace-nowrap">{r.path}</td>
                <td className="text-muted-foreground px-3 py-2 text-xs whitespace-nowrap">
                  {r.scope ? `${r.scope.resource}:${r.scope.mode}` : t.anyKey}
                </td>
                <td className="px-3 py-2">
                  {r.summary}
                  {r.example ? (
                    <details className="mt-1">
                      <summary className="text-muted-foreground cursor-pointer text-xs">
                        {t.example}
                      </summary>
                      <pre className="bg-muted mt-1 overflow-x-auto rounded-md p-2 text-xs">
                        {JSON.stringify(r.example, null, 2)}
                      </pre>
                    </details>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
