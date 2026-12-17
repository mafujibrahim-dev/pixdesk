"use client";

import { ArrowLeft, MoreHorizontal, Pause, Pencil, Play, Plus, Repeat, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/empty-state";
import { useDelete } from "@/components/use-delete";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Badge, Field, Select } from "@/components/ui/misc";
import { formatDate } from "@/lib/format";
import { fill, messages } from "@/lib/i18n";
import { CURRENCIES, formatMoney, type Currency } from "@/lib/money";
import { firstOnOrAfter } from "@/lib/recurring";
import { saveRetainerAction, setRetainerActiveAction } from "@/server/actions/money";
import type { InvoiceFormOptions } from "@/server/invoices";
import type { RetainerRow } from "@/server/retainers";

const t = messages.retainers;
const f = t.fields;

type FormValues = {
  id?: string;
  clientId: string;
  projectId: string;
  description: string;
  amount: string;
  currency: Currency;
  dayOfMonth: number;
  startOn: string;
  paymentProfileId: string;
  active: boolean;
};

export function RetainersView({
  retainers,
  initial,
  options,
  today,
}: {
  retainers: RetainerRow[];
  /** Form values per retainer id, for editing. */
  initial: Record<string, FormValues>;
  options: InvoiceFormOptions;
  today: string;
}) {
  const [form, setForm] = useState<FormValues | null>(null);
  const [pending, start] = useTransition();
  const remove = useDelete();
  const blank = (): FormValues => ({
    clientId: "",
    projectId: "",
    description: "",
    amount: "",
    currency: "USD",
    dayOfMonth: 1,
    startOn: today,
    paymentProfileId: "",
    active: true,
  });

  const toggle = (r: RetainerRow) =>
    start(async () => {
      const res = await setRetainerActiveAction({ id: r.id, active: !r.active });
      if (res.ok) toast.success(r.active ? t.pausedDone : t.resumedDone);
      else toast.error(res.error);
    });

  return (
    <div className="space-y-6">
      <Link
        href="/invoices"
        className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm"
      >
        <ArrowLeft className="size-4" aria-hidden /> {messages.invoices.back}
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t.title}</h1>
          <p className="text-muted-foreground mt-1 text-sm">{t.intro}</p>
        </div>
        <Button onClick={() => setForm(blank())}>
          <Plus aria-hidden /> {t.add}
        </Button>
      </div>

      {retainers.length ? (
        <ul className="divide-y rounded-xl border">
          {retainers.map((r) => {
            const label = `${r.description} · ${r.clientName}`;
            return (
              <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{r.description}</p>
                  <p className="text-muted-foreground text-sm">
                    <Link href={`/clients/${r.clientId}`} className="hover:underline">
                      {r.clientName}
                    </Link>
                    {r.projectTitle ? ` · ${r.projectTitle}` : null}
                  </p>
                </div>
                <div className="text-right text-sm">
                  <p className="font-medium tabular-nums">
                    {fill(t.perMonth, { amount: formatMoney(BigInt(r.amount), r.currency) })}
                  </p>
                  <p className="text-muted-foreground">
                    {r.active
                      ? fill(t.nextDraft, { date: formatDate(r.nextOn) })
                      : fill(t.day, { day: r.dayOfMonth })}
                  </p>
                </div>
                <Badge tone={r.active ? "green" : "slate"}>{r.active ? t.active : t.paused}</Badge>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`${messages.common.more}: ${label}`}
                    >
                      <MoreHorizontal aria-hidden />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => setForm(initial[r.id] ?? null)}>
                      <Pencil /> {messages.common.edit}
                    </DropdownMenuItem>
                    <DropdownMenuItem disabled={pending} onSelect={() => toggle(r)}>
                      {r.active ? <Pause /> : <Play />} {r.active ? t.pause : t.resume}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      destructive
                      onSelect={() => remove({ type: "retainer", id: r.id, label })}
                    >
                      <Trash2 /> {messages.common.delete}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState
          icon={Repeat}
          title={t.empty}
          body={t.emptyBody}
          cta={t.emptyCta}
          onClick={() => setForm(blank())}
        />
      )}

      <Dialog open={Boolean(form)} onOpenChange={(o) => !o && setForm(null)}>
        <DialogContent className="sm:max-w-xl">
          {form ? (
            <RetainerForm
              initial={form}
              options={options}
              today={today}
              onDone={() => setForm(null)}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function RetainerForm({
  initial,
  options: o,
  today,
  onDone,
}: {
  initial: FormValues;
  options: InvoiceFormOptions;
  today: string;
  onDone: () => void;
}) {
  const [v, setV] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const set = <K extends keyof FormValues>(k: K, value: FormValues[K]) =>
    setV((s) => ({ ...s, [k]: value }));
  const projects = o.projects.filter((p) => p.clientId === v.clientId);
  const id = (k: string) => `retainer-${k}`;
  const day = Number(v.dayOfMonth);
  const firstDraft =
    /^\d{4}-\d{2}-\d{2}$/.test(v.startOn) && day >= 1 && day <= 28
      ? firstOnOrAfter(v.startOn, day)
      : null;

  const submit = () =>
    start(async () => {
      const res = await saveRetainerAction({ ...v, dayOfMonth: day });
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        toast.error(res.error);
        return;
      }
      toast.success(t.created);
      onDone();
    });

  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <DialogHeader>
        <DialogTitle>{v.id ? t.editTitle : t.newTitle}</DialogTitle>
        <DialogDescription>{t.intro}</DialogDescription>
      </DialogHeader>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={f.client} htmlFor={id("client")} error={errors.clientId}>
          <Select
            id={id("client")}
            value={v.clientId}
            aria-invalid={Boolean(errors.clientId)}
            onChange={(e) => setV((s) => ({ ...s, clientId: e.target.value, projectId: "" }))}
          >
            <option value="">—</option>
            {o.clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={f.project} htmlFor={id("project")}>
          <Select
            id={id("project")}
            value={v.projectId}
            disabled={!v.clientId}
            onChange={(e) => {
              const p = o.projects.find((x) => x.id === e.target.value);
              setV((s) => ({
                ...s,
                projectId: e.target.value,
                currency: p?.currency ?? s.currency,
                description: s.description || p?.title || "",
              }));
            }}
          >
            <option value="">{f.noProject}</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label={f.description}
          htmlFor={id("description")}
          error={errors.description}
          className="sm:col-span-2"
        >
          <Input
            id={id("description")}
            maxLength={300}
            placeholder={f.descriptionPlaceholder}
            value={v.description}
            onChange={(e) => set("description", e.target.value)}
          />
        </Field>
        <Field label={f.amount} htmlFor={id("amount")} error={errors.amount}>
          <div className="flex gap-2">
            <Input
              id={id("amount")}
              inputMode="decimal"
              value={v.amount}
              aria-invalid={Boolean(errors.amount)}
              onChange={(e) => set("amount", e.target.value)}
            />
            <Select
              aria-label={f.currency}
              className="w-24 shrink-0"
              value={v.currency}
              onChange={(e) => set("currency", e.target.value as Currency)}
            >
              {CURRENCIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
          </div>
        </Field>
        <Field label={f.dayOfMonth} htmlFor={id("day")} error={errors.dayOfMonth} hint={f.dayHint}>
          <Input
            id={id("day")}
            type="number"
            min={1}
            max={28}
            value={v.dayOfMonth}
            onChange={(e) => set("dayOfMonth", Number(e.target.value))}
          />
        </Field>
        <Field
          label={f.startOn}
          htmlFor={id("start")}
          error={errors.startOn}
          hint={firstDraft ? fill(t.nextDraft, { date: formatDate(firstDraft) }) : undefined}
        >
          <Input
            id={id("start")}
            type="date"
            min={v.id ? undefined : today}
            value={v.startOn}
            onChange={(e) => set("startOn", e.target.value)}
          />
        </Field>
        <Field label={f.paymentProfile} htmlFor={id("profile")}>
          <Select
            id={id("profile")}
            value={v.paymentProfileId}
            onChange={(e) => set("paymentProfileId", e.target.value)}
          >
            <option value="">{f.noProfile}</option>
            {o.profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          {messages.common.cancel}
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? messages.common.saving : messages.common.save}
        </Button>
      </DialogFooter>
    </form>
  );
}
