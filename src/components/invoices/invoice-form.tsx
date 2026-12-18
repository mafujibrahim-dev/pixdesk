"use client";

import { Plus, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, Select, Textarea } from "@/components/ui/misc";
import { addDays } from "@/lib/date-range";
import { parsePercentBp } from "@/lib/fx";
import { fill, messages } from "@/lib/i18n";
import { invoiceTotals, lineAmount, parseQty } from "@/lib/invoice";
import { CURRENCIES, formatMoney, minorToInput, parseToMinor, type Currency } from "@/lib/money";
import { ratesAction, saveInvoiceAction } from "@/server/actions/money";
import type { InvoiceFormOptions } from "@/server/invoices";

const t = messages.invoices;
const f = t.fields;

type Line = {
  key: number;
  /** Saved line id ("" for a new line); keeps billed time linked when the draft is edited. */
  id: string;
  projectId: string;
  description: string;
  qty: string;
  unit: string;
};
type State = {
  clientId: string;
  currency: Currency;
  issueDate: string;
  dueDate: string;
  taxPercent: string;
  taxLabel: string;
  paymentProfileId: string;
  notes: string;
  rateToBdt: string;
  rateToReporting: string;
  rateManual: boolean;
  lines: Line[];
};

export type InvoiceFormInitial = Omit<State, "lines"> & {
  id?: string;
  number?: string;
  lines: Omit<Line, "key">[];
};

let nextKey = 1;
const blankLine = (): Line => ({
  key: nextKey++,
  id: "",
  projectId: "",
  description: "",
  qty: "1",
  unit: "",
});

function money(v: string, c: Currency) {
  try {
    return v ? parseToMinor(v, c) : null;
  } catch {
    return null;
  }
}
function qty(v: string) {
  try {
    return parseQty(v);
  } catch {
    return null;
  }
}

export function InvoiceForm({
  options: o,
  initial,
  defaults,
  today,
}: {
  options: InvoiceFormOptions;
  /** An existing draft to edit. */
  initial?: InvoiceFormInitial;
  /** New invoice for a client or a project. */
  defaults?: { clientId?: string; projectId?: string };
  today: string;
}) {
  const router = useRouter();
  const [v, setV] = useState<State>(() => {
    if (initial) return { ...initial, lines: initial.lines.map((l) => ({ ...l, key: nextKey++ })) };
    const project = o.projects.find((p) => p.id === defaults?.projectId);
    const clientId = project?.clientId ?? defaults?.clientId ?? "";
    return {
      clientId,
      currency: project?.currency ?? "USD",
      issueDate: today,
      dueDate: addDays(today, o.dueDays),
      taxPercent: "",
      taxLabel: "",
      paymentProfileId: o.defaultProfileId,
      notes: "",
      rateToBdt: "",
      rateToReporting: "",
      rateManual: false,
      lines: project
        ? [
            {
              key: nextKey++,
              id: "",
              projectId: project.id,
              description: project.title,
              qty: "1",
              unit: project.value ? minorToInput(BigInt(project.value), project.currency) : "",
            },
          ]
        : [blankLine()],
    };
  });
  const [dueTouched, setDueTouched] = useState(Boolean(initial));
  const [rateState, setRateState] = useState<"idle" | "loading" | "failed">("idle");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const set = <K extends keyof State>(k: K, value: State[K]) => setV((s) => ({ ...s, [k]: value }));
  const setLine = (key: number, patch: Partial<Line>) =>
    setV((s) => ({ ...s, lines: s.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) }));

  const projects = o.projects.filter((p) => p.clientId === v.clientId);
  const reporting = o.reportingCurrency;

  // The day's rate for the issue date (an edit keeps its stored rate until the date or currency changes).
  const rateKey = `${v.issueDate}|${v.currency}`;
  const firstKey = useRef(initial ? rateKey : "");
  useEffect(() => {
    if (rateKey === firstKey.current) return;
    firstKey.current = "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v.issueDate) || v.issueDate > today) return;
    let live = true;
    setRateState("loading");
    const timer = setTimeout(async () => {
      const res = await ratesAction({ day: v.issueDate, currency: v.currency });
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
  }, [rateKey, v.issueDate, v.currency, today]);

  const totals = useMemo(() => {
    const lines = v.lines.map((l) => ({ q: qty(l.qty), u: money(l.unit, v.currency) }));
    let taxBp = 0;
    try {
      taxBp = parsePercentBp(v.taxPercent || "0");
    } catch {
      return null;
    }
    if (lines.some((l) => l.q === null || l.u === null)) return null;
    return invoiceTotals(
      lines.map((l) => ({ qtyMilli: l.q!, unitMinor: l.u! })),
      taxBp,
    );
  }, [v.lines, v.currency, v.taxPercent]);

  const addProject = (id: string) => {
    const p = o.projects.find((x) => x.id === id);
    if (!p) return;
    setV((s) => {
      const empty = s.lines.length === 1 && !s.lines[0]!.description && !s.lines[0]!.unit;
      const line: Line = {
        key: nextKey++,
        id: "",
        projectId: p.id,
        description: p.title,
        qty: "1",
        unit: p.value && p.currency === s.currency ? minorToInput(BigInt(p.value), p.currency) : "",
      };
      return {
        ...s,
        currency: empty ? p.currency : s.currency,
        lines: empty
          ? [{ ...line, unit: p.value ? minorToInput(BigInt(p.value), p.currency) : "" }]
          : [...s.lines, line],
      };
    });
  };

  const submit = () =>
    start(async () => {
      const res = await saveInvoiceAction({
        id: initial?.id,
        clientId: v.clientId,
        currency: v.currency,
        issueDate: v.issueDate,
        dueDate: v.dueDate,
        taxLabel: v.taxLabel,
        taxPercent: v.taxPercent,
        paymentProfileId: v.paymentProfileId,
        notes: v.notes,
        rateToBdt: v.currency === "BDT" ? "" : v.rateToBdt,
        rateToReporting: v.currency === reporting ? "" : v.rateToReporting,
        rateManual: v.rateManual,
        items: v.lines.map(({ id, projectId, description, qty, unit }) => ({
          id,
          projectId,
          description,
          qty,
          unit,
        })),
      });
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        toast.error(res.error);
        return;
      }
      toast.success(t.updated);
      router.push(`/invoices/${res.data}`);
    });

  const id = (k: string) => `invoice-${k}`;

  return (
    <form
      noValidate
      className="space-y-8"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field
          label={f.client}
          htmlFor={id("client")}
          error={errors.clientId}
          className="lg:col-span-2"
        >
          <Select
            id={id("client")}
            value={v.clientId}
            aria-invalid={Boolean(errors.clientId)}
            onChange={(e) =>
              setV((s) => ({
                ...s,
                clientId: e.target.value,
                lines: s.lines.map((l) => ({ ...l, projectId: "" })),
              }))
            }
          >
            <option value="">—</option>
            {o.clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={f.currency} htmlFor={id("currency")}>
          <Select
            id={id("currency")}
            value={v.currency}
            onChange={(e) => set("currency", e.target.value as Currency)}
          >
            {CURRENCIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Select>
        </Field>
        <Field label={f.paymentProfile} htmlFor={id("profile")}>
          {o.profiles.length ? (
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
          ) : (
            <Link
              id={id("profile")}
              href="/settings/money"
              className="text-primary flex h-9 items-center text-sm underline-offset-4 hover:underline"
            >
              {f.addProfile}
            </Link>
          )}
        </Field>
        <Field label={f.issueDate} htmlFor={id("issue")} error={errors.issueDate}>
          <Input
            id={id("issue")}
            type="date"
            max={today}
            value={v.issueDate}
            onChange={(e) => {
              const issueDate = e.target.value;
              setV((s) => ({
                ...s,
                issueDate,
                dueDate:
                  !dueTouched && /^\d{4}-\d{2}-\d{2}$/.test(issueDate)
                    ? addDays(issueDate, o.dueDays)
                    : s.dueDate,
              }));
            }}
          />
        </Field>
        <Field label={f.dueDate} htmlFor={id("due")} error={errors.dueDate}>
          <Input
            id={id("due")}
            type="date"
            min={v.issueDate}
            value={v.dueDate}
            aria-invalid={Boolean(errors.dueDate)}
            onChange={(e) => {
              setDueTouched(true);
              set("dueDate", e.target.value);
            }}
          />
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
                  : v.rateManual
                    ? messages.payments.rateTyped
                    : fill(messages.payments.rateFetched, { day: v.issueDate })
            }
          >
            <Input
              id={id("rate")}
              inputMode="decimal"
              value={v.rateToBdt}
              aria-invalid={Boolean(errors.rateToBdt)}
              onChange={(e) => setV((s) => ({ ...s, rateToBdt: e.target.value, rateManual: true }))}
            />
          </Field>
        ) : null}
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
              onChange={(e) => set("rateToReporting", e.target.value)}
            />
          </Field>
        ) : null}
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-medium">{t.lines}</h2>
          {projects.length ? (
            <Select
              aria-label={t.addProject}
              className="w-56"
              value=""
              onChange={(e) => addProject(e.target.value)}
            >
              <option value="">{t.addProject}</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </Select>
          ) : null}
        </div>
        {errors.items ? <p className="text-destructive text-sm">{errors.items}</p> : null}
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-muted/40 text-muted-foreground text-left">
              <tr>
                <th className="px-3 py-2 font-medium">{t.line.description}</th>
                <th className="w-44 px-3 py-2 font-medium">{t.line.project}</th>
                <th className="w-24 px-3 py-2 font-medium">{t.line.qty}</th>
                <th className="w-32 px-3 py-2 font-medium">{t.line.unit}</th>
                <th className="w-32 px-3 py-2 text-right font-medium">{t.line.amount}</th>
                <th className="w-10" />
              </tr>
            </thead>
            <tbody className="divide-y">
              {v.lines.map((l, n) => {
                const q = qty(l.qty);
                const u = money(l.unit, v.currency);
                const err = (k: string) => errors[`items.${n}.${k}`];
                return (
                  <tr key={l.key} className="align-top">
                    <td className="px-2 py-2">
                      <Input
                        aria-label={`${t.line.description} ${n + 1}`}
                        value={l.description}
                        maxLength={300}
                        aria-invalid={Boolean(err("description"))}
                        onChange={(e) => setLine(l.key, { description: e.target.value })}
                      />
                      {err("description") ? (
                        <p className="text-destructive mt-1 text-xs">{err("description")}</p>
                      ) : null}
                    </td>
                    <td className="px-2 py-2">
                      <Select
                        aria-label={`${t.line.project} ${n + 1}`}
                        value={l.projectId}
                        disabled={!v.clientId}
                        onChange={(e) => setLine(l.key, { projectId: e.target.value })}
                      >
                        <option value="">{t.line.noProject}</option>
                        {projects.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.title}
                          </option>
                        ))}
                      </Select>
                    </td>
                    <td className="px-2 py-2">
                      <Input
                        aria-label={`${t.line.qty} ${n + 1}`}
                        inputMode="decimal"
                        value={l.qty}
                        aria-invalid={Boolean(err("qty"))}
                        onChange={(e) => setLine(l.key, { qty: e.target.value })}
                      />
                      {err("qty") ? (
                        <p className="text-destructive mt-1 text-xs">{err("qty")}</p>
                      ) : null}
                    </td>
                    <td className="px-2 py-2">
                      <Input
                        aria-label={`${t.line.unit} ${n + 1}`}
                        inputMode="decimal"
                        value={l.unit}
                        aria-invalid={Boolean(err("unit"))}
                        onChange={(e) => setLine(l.key, { unit: e.target.value })}
                      />
                      {err("unit") ? (
                        <p className="text-destructive mt-1 text-xs">{err("unit")}</p>
                      ) : null}
                    </td>
                    <td className="px-3 py-3.5 text-right tabular-nums">
                      {q !== null && u !== null ? formatMoney(lineAmount(q, u), v.currency) : "—"}
                    </td>
                    <td className="px-1 py-2">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={fill(t.line.remove, { n: n + 1 })}
                        disabled={v.lines.length === 1}
                        onClick={() =>
                          setV((s) => ({ ...s, lines: s.lines.filter((x) => x.key !== l.key) }))
                        }
                      >
                        <X aria-hidden />
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={v.lines.length >= 50}
          onClick={() => setV((s) => ({ ...s, lines: [...s.lines, blankLine()] }))}
        >
          <Plus aria-hidden /> {t.addLine}
        </Button>
      </section>

      <section className="grid gap-6 md:grid-cols-[1fr_18rem]">
        <div className="grid gap-4 sm:grid-cols-[8rem_1fr]">
          <Field label={f.taxPercent} htmlFor={id("tax")} error={errors.taxPercent}>
            <Input
              id={id("tax")}
              inputMode="decimal"
              placeholder="0"
              value={v.taxPercent}
              onChange={(e) => set("taxPercent", e.target.value)}
            />
          </Field>
          <Field label={f.taxLabel} htmlFor={id("tax-label")}>
            <Input
              id={id("tax-label")}
              maxLength={40}
              placeholder={f.taxLabelPlaceholder}
              value={v.taxLabel}
              onChange={(e) => set("taxLabel", e.target.value)}
            />
          </Field>
          <Field label={f.notes} htmlFor={id("notes")} className="sm:col-span-2">
            <Textarea
              id={id("notes")}
              rows={3}
              maxLength={2000}
              placeholder={f.notesPlaceholder}
              value={v.notes}
              onChange={(e) => set("notes", e.target.value)}
            />
          </Field>
        </div>
        <dl
          className="bg-muted/40 grid h-fit grid-cols-[1fr_auto] gap-x-3 gap-y-1.5 rounded-xl border p-4 text-sm tabular-nums"
          aria-live="polite"
        >
          <dt className="text-muted-foreground">{t.subtotal}</dt>
          <dd className="text-right">{totals ? formatMoney(totals.subtotal, v.currency) : "—"}</dd>
          {totals && totals.tax > 0n ? (
            <>
              <dt className="text-muted-foreground">
                {fill(t.tax, { label: v.taxLabel || t.taxDefault, percent: v.taxPercent })}
              </dt>
              <dd className="text-right">{formatMoney(totals.tax, v.currency)}</dd>
            </>
          ) : null}
          <dt className="border-t pt-1.5 font-semibold">{t.total}</dt>
          <dd className="border-t pt-1.5 text-right font-semibold">
            {totals ? formatMoney(totals.total, v.currency) : "—"}
          </dd>
        </dl>
      </section>

      <div className="flex justify-end gap-2">
        <Button asChild variant="outline">
          <Link href={initial?.id ? `/invoices/${initial.id}` : "/invoices"}>
            {messages.common.cancel}
          </Link>
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? messages.common.saving : messages.common.save}
        </Button>
      </div>
    </form>
  );
}
