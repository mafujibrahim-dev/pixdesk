"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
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
import { convertMinor, isRate, parseRate } from "@/lib/fx";
import { fill, messages } from "@/lib/i18n";
import { CURRENCIES, formatMoney, minorToInput, parseToMinor, type Currency } from "@/lib/money";
import { EXPENSE_CATEGORIES } from "@/lib/validation/money";
import { ratesAction, saveExpenseAction } from "@/server/actions/money";
import type { ExpenseCategory, ExpenseRow } from "@/server/expenses";

const t = messages.expenses;
const f = t.fields;

export type ExpenseOptions = {
  clients: { id: string; name: string }[];
  projects: { id: string; title: string; clientId: string }[];
  reportingCurrency: Currency;
};

type State = {
  description: string;
  amount: string;
  currency: Currency;
  spentOn: string;
  category: ExpenseCategory;
  clientId: string;
  projectId: string;
  rateToBdt: string;
  rateToReporting: string;
  rateManual: boolean;
  repeatsMonthly: boolean;
  note: string;
};

export function ExpenseFormDialog({
  open,
  onOpenChange,
  options,
  expense,
  defaultClientId,
  today,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  options: ExpenseOptions;
  expense?: ExpenseRow;
  defaultClientId?: string;
  today: string;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
        {open ? (
          <ExpenseForm
            options={options}
            expense={expense}
            defaultClientId={defaultClientId}
            today={today}
            onDone={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function ExpenseForm({
  options: o,
  expense: e,
  defaultClientId,
  today,
  onDone,
}: {
  options: ExpenseOptions;
  expense?: ExpenseRow;
  defaultClientId?: string;
  today: string;
  onDone: () => void;
}) {
  const [v, setV] = useState<State>(() =>
    e
      ? {
          description: e.description,
          amount: minorToInput(BigInt(e.amount), e.currency),
          currency: e.currency,
          spentOn: e.spentOn,
          category: e.category,
          clientId: e.clientId ?? "",
          projectId: e.projectId ?? "",
          rateToBdt: e.rateToBdt,
          rateToReporting: e.rateToReporting,
          rateManual: e.rateManual,
          repeatsMonthly: e.repeatsMonthly,
          note: e.note ?? "",
        }
      : {
          description: "",
          amount: "",
          currency: "USD",
          spentOn: today,
          category: "tools",
          clientId: defaultClientId ?? "",
          projectId: "",
          rateToBdt: "",
          rateToReporting: "",
          rateManual: false,
          repeatsMonthly: false,
          note: "",
        },
  );
  const [rateState, setRateState] = useState<"idle" | "loading" | "failed">("idle");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const set = <K extends keyof State>(k: K, value: State[K]) => setV((s) => ({ ...s, [k]: value }));
  const reporting = o.reportingCurrency;
  const projects = o.projects.filter((p) => !v.clientId || p.clientId === v.clientId);

  // The day's rate (an edit keeps its stored rate until the date or currency changes).
  const rateKey = `${v.spentOn}|${v.currency}`;
  const firstKey = useRef(e ? rateKey : "");
  useEffect(() => {
    if (rateKey === firstKey.current) return;
    firstKey.current = "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v.spentOn) || v.spentOn > today) return;
    let live = true;
    setRateState("loading");
    const timer = setTimeout(async () => {
      const res = await ratesAction({ day: v.spentOn, currency: v.currency });
      if (!live) return;
      const toBdt = res.ok ? (res.data.toBdt?.rate ?? "") : "";
      const toRep = res.ok ? (res.data.toReporting?.rate ?? "") : "";
      setRateState(toBdt ? "idle" : "failed");
      setV((s) => ({
        ...s,
        rateToBdt: s.rateManual ? s.rateToBdt : toBdt,
        rateToReporting: toRep || s.rateToReporting,
      }));
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [rateKey, v.spentOn, v.currency, today]);

  let bdtPreview: string | null = null;
  try {
    const amount = parseToMinor(v.amount, v.currency);
    if (v.currency === "BDT") bdtPreview = null;
    else if (amount > 0n && isRate(v.rateToBdt)) {
      bdtPreview = formatMoney(
        convertMinor(amount, v.currency, "BDT", parseRate(v.rateToBdt)),
        "BDT",
      );
    }
  } catch {
    bdtPreview = null;
  }

  const submit = () =>
    start(async () => {
      const res = await saveExpenseAction({
        id: e?.id,
        ...v,
        rateToBdt: v.currency === "BDT" ? "" : v.rateToBdt,
        rateToReporting: v.currency === reporting ? "" : v.rateToReporting,
      });
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        toast.error(res.error);
        return;
      }
      toast.success(t.created);
      onDone();
    });

  const id = (k: string) => `expense-${k}`;
  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={(ev) => {
        ev.preventDefault();
        submit();
      }}
    >
      <DialogHeader>
        <DialogTitle>{e ? t.editTitle : t.newTitle}</DialogTitle>
        <DialogDescription className="sr-only">{t.newTitle}</DialogDescription>
      </DialogHeader>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={f.description}
          htmlFor={id("description")}
          error={errors.description}
          className="sm:col-span-2"
        >
          <Input
            id={id("description")}
            autoFocus={!e}
            maxLength={300}
            placeholder={f.descriptionPlaceholder}
            value={v.description}
            aria-invalid={Boolean(errors.description)}
            onChange={(ev) => set("description", ev.target.value)}
          />
        </Field>
        <Field label={f.amount} htmlFor={id("amount")} error={errors.amount}>
          <div className="flex gap-2">
            <Input
              id={id("amount")}
              inputMode="decimal"
              value={v.amount}
              aria-invalid={Boolean(errors.amount)}
              onChange={(ev) => set("amount", ev.target.value)}
            />
            <Select
              aria-label={f.currency}
              className="w-24 shrink-0"
              value={v.currency}
              onChange={(ev) => set("currency", ev.target.value as Currency)}
            >
              {CURRENCIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
          </div>
        </Field>
        <Field label={f.spentOn} htmlFor={id("date")} error={errors.spentOn}>
          <Input
            id={id("date")}
            type="date"
            max={today}
            value={v.spentOn}
            onChange={(ev) => set("spentOn", ev.target.value)}
          />
        </Field>
        <Field label={f.category} htmlFor={id("category")}>
          <Select
            id={id("category")}
            value={v.category}
            onChange={(ev) => set("category", ev.target.value as ExpenseCategory)}
          >
            {EXPENSE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t.categories[c]}
              </option>
            ))}
          </Select>
        </Field>
        {v.currency !== "BDT" ? (
          <Field
            label={f.rateToBdt}
            htmlFor={id("rate")}
            error={errors.rateToBdt}
            hint={
              rateState === "loading"
                ? messages.payments.rateFetching
                : rateState === "failed" && !v.rateToBdt
                  ? messages.payments.rateFailed
                  : bdtPreview
                    ? `= ${bdtPreview}`
                    : undefined
            }
          >
            <Input
              id={id("rate")}
              inputMode="decimal"
              value={v.rateToBdt}
              aria-invalid={Boolean(errors.rateToBdt)}
              onChange={(ev) =>
                setV((s) => ({ ...s, rateToBdt: ev.target.value, rateManual: true }))
              }
            />
          </Field>
        ) : (
          <div />
        )}
        <Field label={f.client} htmlFor={id("client")}>
          <Select
            id={id("client")}
            value={v.clientId}
            onChange={(ev) => setV((s) => ({ ...s, clientId: ev.target.value, projectId: "" }))}
          >
            <option value="">{f.noClient}</option>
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
            onChange={(ev) => {
              const p = o.projects.find((x) => x.id === ev.target.value);
              setV((s) => ({
                ...s,
                projectId: ev.target.value,
                clientId: p?.clientId ?? s.clientId,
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
        {v.currency !== reporting && v.currency !== "BDT" ? (
          <Field
            label={fill(f.rateToReporting, { currency: reporting })}
            htmlFor={id("rate-rep")}
            error={errors.rateToReporting}
          >
            <Input
              id={id("rate-rep")}
              inputMode="decimal"
              value={v.rateToReporting}
              onChange={(ev) => set("rateToReporting", ev.target.value)}
            />
          </Field>
        ) : null}
        <Field label={f.note} htmlFor={id("note")} className="sm:col-span-2">
          <Input
            id={id("note")}
            maxLength={1000}
            value={v.note}
            onChange={(ev) => set("note", ev.target.value)}
          />
        </Field>
        <label className="flex items-start gap-2 text-sm sm:col-span-2">
          <input
            type="checkbox"
            className="mt-0.5 size-4"
            checked={v.repeatsMonthly}
            onChange={(ev) => set("repeatsMonthly", ev.target.checked)}
          />
          <span>
            {f.repeatsMonthly}
            <span className="text-muted-foreground block text-xs">{f.repeatsHint}</span>
          </span>
        </label>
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
