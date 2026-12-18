"use client";

import { ReceiptText } from "lucide-react";
import { useState, useTransition } from "react";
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
import { hoursQtyMilli } from "@/lib/hourly";
import { fill, messages } from "@/lib/i18n";
import { lineAmount } from "@/lib/invoice";
import { formatMoney, minorToInput, parseToMinor, type Currency } from "@/lib/money";
import { hoursText } from "@/lib/timekeeping";
import { billTimeAction } from "@/server/actions/time";
import type { ProjectHourly } from "@/server/hourly";

const t = messages.hourly;

/** Effective hourly rate line under the project's time totals. */
export function ProjectRate({
  hourly: h,
  currency,
  value,
  totalSeconds,
}: {
  hourly: ProjectHourly;
  currency: Currency;
  value: string | null;
  totalSeconds: number;
}) {
  const amount = h.rate ? fill(t.perHour, { amount: formatMoney(BigInt(h.rate), currency) }) : null;
  const basis =
    h.basis === "hourly"
      ? t.hourlyBasis
      : h.basis === "retainer"
        ? fill(t.retainerBasis, { hours: hoursText(h.seconds) })
        : value
          ? fill(t.fixedBasis, {
              value: formatMoney(BigInt(value), currency),
              hours: hoursText(totalSeconds),
            })
          : null;
  const missing =
    h.basis === "hourly" || value || h.basis === "retainer"
      ? h.seconds || h.basis === "hourly"
        ? null
        : t.noTime
      : t.noRate;
  return (
    <div className="mt-1 text-sm">
      {amount ? (
        <p>
          <span className="text-muted-foreground">{t.rate}: </span>
          <span className="font-semibold tabular-nums">{amount}</span>
          {basis ? <span className="text-muted-foreground"> · {basis}</span> : null}
        </p>
      ) : (
        <p className="text-muted-foreground">{missing ?? t.noTime}</p>
      )}
      {h.receivedBdtRate ? (
        <p className="text-muted-foreground">
          {fill(t.received, { amount: formatMoney(BigInt(h.receivedBdtRate), "BDT") })}
        </p>
      ) : null}
    </div>
  );
}

/** "Bill unbilled time" button + dialog. */
export function BillTimeButton({
  projectId,
  clientName,
  currency,
  unbilledSeconds,
  defaultRate,
}: {
  projectId: string;
  clientName: string;
  currency: Currency;
  unbilledSeconds: number;
  /** The project's hourly rate, if it has one (minor units). */
  defaultRate: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [rate, setRate] = useState(defaultRate ? minorToInput(BigInt(defaultRate), currency) : "");
  const [by, setBy] = useState<"task" | "total">("task");
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();

  let total: string | null = null;
  try {
    const unit = rate ? parseToMinor(rate, currency) : 0n;
    if (unit > 0n) {
      total = formatMoney(lineAmount(hoursQtyMilli(unbilledSeconds), unit), currency);
    }
  } catch {
    total = null;
  }

  const submit = () =>
    start(async () => {
      const res = await billTimeAction({ projectId, by, rate });
      if (!res.ok) {
        setError(res.fieldErrors?.rate ?? res.error);
        toast.error(res.error);
        return;
      }
      setOpen(false);
      toast.success(fill(t.billed, { number: res.data.number }), {
        action: {
          label: t.openInvoice,
          onClick: () => window.location.assign(`/invoices/${res.data.invoiceId}`),
        },
      });
    });

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        disabled={unbilledSeconds <= 0}
        onClick={() => {
          setError(undefined);
          setOpen(true);
        }}
      >
        <ReceiptText /> {t.bill}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t.billTitle}</DialogTitle>
            <DialogDescription>
              {fill(t.billHint, { client: clientName, currency })}
            </DialogDescription>
          </DialogHeader>
          <form
            id="bill-time"
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <Field label={fill(t.billRate, { currency })} htmlFor="bill-rate" error={error}>
              <Input
                id="bill-rate"
                inputMode="decimal"
                value={rate}
                autoFocus
                onChange={(e) => setRate(e.target.value)}
              />
            </Field>
            <Field label={t.billBy} htmlFor="bill-by">
              <Select
                id="bill-by"
                value={by}
                onChange={(e) => setBy(e.target.value as "task" | "total")}
              >
                <option value="task">{t.byTask}</option>
                <option value="total">{t.byTotal}</option>
              </Select>
            </Field>
            <p className="text-sm tabular-nums" aria-live="polite">
              {fill(t.billPreview, {
                hours: hoursText(unbilledSeconds),
                rate: rate || "—",
                total: total ?? "—",
              })}
            </p>
          </form>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              {messages.common.cancel}
            </Button>
            <Button type="submit" form="bill-time" disabled={pending}>
              {t.bill}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
