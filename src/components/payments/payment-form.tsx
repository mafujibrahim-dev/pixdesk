"use client";

import { RotateCcw } from "lucide-react";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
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
import { formatPercentBp, isRate, parseRate, settle, suggestFees } from "@/lib/fx";
import { fill, messages } from "@/lib/i18n";
import { CURRENCIES, formatMoney, minorToInput, parseToMinor, type Currency } from "@/lib/money";
import { ratesAction, savePaymentAction } from "@/server/actions/money";
import type { FeeProfile } from "@/server/money-settings";
import type { PaymentFormOptions, PaymentRow } from "@/server/payments";

const t = messages.payments;
const f = t.fields;

type State = {
  clientId: string;
  projectId: string;
  invoiceId: string;
  receivedOn: string;
  currency: Currency;
  gross: string;
  platformFeeId: string;
  withdrawalFeeId: string;
  platformFee: string;
  withdrawalFee: string;
  rateToBdt: string;
  rateToReporting: string;
  rateManual: boolean;
  method: string;
  note: string;
};

export type PaymentDefaults = { clientId?: string; projectId?: string; invoiceId?: string };

export function PaymentFormDialog({
  open,
  onOpenChange,
  options,
  payment,
  defaults,
  today,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  options: PaymentFormOptions;
  payment?: PaymentRow;
  defaults?: PaymentDefaults;
  /** Today's Dhaka date, YYYY-MM-DD. */
  today: string;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        {open ? (
          <PaymentForm
            options={options}
            payment={payment}
            defaults={defaults}
            today={today}
            onDone={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

const fee = (fees: FeeProfile[], id: string) => fees.find((x) => x.id === id);
const minorOr0 = (v: string, c: Currency) => {
  try {
    return v ? parseToMinor(v, c) : 0n;
  } catch {
    return null;
  }
};

/** Platform fee profile for a project's "source platform", or Direct, or none. */
function platformFor(fees: FeeProfile[], sourcePlatform: string | null | undefined) {
  const active = fees.filter((x) => x.kind === "platform" && x.active);
  const key = sourcePlatform?.trim().toLowerCase();
  return (
    active.find((x) => key && x.name.toLowerCase() === key) ??
    active.find((x) => x.name.toLowerCase() === "direct")
  );
}

function initialState(
  o: PaymentFormOptions,
  today: string,
  payment?: PaymentRow,
  d?: PaymentDefaults,
): State {
  if (payment) {
    const c = payment.currency;
    return {
      clientId: payment.clientId,
      projectId: payment.projectId ?? "",
      invoiceId: payment.invoiceId ?? "",
      receivedOn: payment.receivedOn,
      currency: c,
      gross: minorToInput(BigInt(payment.gross), c),
      platformFeeId: payment.platformFeeId ?? "",
      withdrawalFeeId: payment.withdrawalFeeId ?? "",
      platformFee: minorToInput(BigInt(payment.platformFee), c),
      withdrawalFee: minorToInput(BigInt(payment.withdrawalFee), c),
      rateToBdt: payment.rateToBdt,
      rateToReporting: payment.rateToReporting,
      rateManual: payment.rateManual,
      method: payment.method ?? "",
      note: payment.note ?? "",
    };
  }
  const invoice = o.invoices.find((x) => x.id === d?.invoiceId);
  const project = o.projects.find((x) => x.id === (d?.projectId || invoice?.projectId));
  const withdrawal = o.fees.find((x) => x.kind === "withdrawal" && x.active);
  const currency = invoice?.currency ?? project?.currency ?? "USD";
  return {
    clientId: invoice?.clientId ?? project?.clientId ?? d?.clientId ?? "",
    projectId: project?.id ?? "",
    invoiceId: invoice?.id ?? "",
    receivedOn: today,
    currency,
    gross: invoice && BigInt(invoice.due) > 0n ? minorToInput(BigInt(invoice.due), currency) : "",
    platformFeeId: platformFor(o.fees, project?.sourcePlatform)?.id ?? "",
    withdrawalFeeId: withdrawal?.id ?? "",
    platformFee: "",
    withdrawalFee: "",
    rateToBdt: "",
    rateToReporting: "",
    rateManual: false,
    method: withdrawal?.name ?? "",
    note: "",
  };
}

function PaymentForm({
  options: o,
  payment,
  defaults,
  today,
  onDone,
}: {
  options: PaymentFormOptions;
  payment?: PaymentRow;
  defaults?: PaymentDefaults;
  today: string;
  onDone: () => void;
}) {
  const [v, setV] = useState<State>(() => initialState(o, today, payment, defaults));
  // Fees follow the fee profiles until you type a fee yourself.
  const [feesTyped, setFeesTyped] = useState(Boolean(payment));
  const [fetched, setFetched] = useState<{
    key: string;
    toBdt: string | null;
    toReporting: string | null;
    state: "loading" | "done";
  } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const set = <K extends keyof State>(k: K, value: State[K]) => setV((s) => ({ ...s, [k]: value }));

  const reporting = o.reportingCurrency;
  const projects = o.projects.filter((x) => x.clientId === v.clientId);
  const invoices = o.invoices.filter(
    (x) => x.clientId === v.clientId && (BigInt(x.due) > 0n || x.id === v.invoiceId),
  );

  // Suggested fees from the chosen profiles.
  useEffect(() => {
    if (feesTyped) return;
    const gross = minorOr0(v.gross, v.currency);
    if (gross === null) return;
    const pf = fee(o.fees, v.platformFeeId);
    const wf = fee(o.fees, v.withdrawalFeeId);
    const s = suggestFees(
      gross,
      { percentBp: pf?.percentBp ?? 0, fixedMinor: BigInt(pf?.fixedMinor ?? "0") },
      { percentBp: wf?.percentBp ?? 0, fixedMinor: BigInt(wf?.fixedMinor ?? "0") },
    );
    setV((cur) => ({
      ...cur,
      platformFee: s.platformFee ? minorToInput(s.platformFee, cur.currency) : "",
      withdrawalFee: s.withdrawalFee ? minorToInput(s.withdrawalFee, cur.currency) : "",
    }));
  }, [feesTyped, v.gross, v.currency, v.platformFeeId, v.withdrawalFeeId, o.fees]);

  // The day's rates for this date and currency (an edit keeps its stored rates until you change them).
  const rateKey = `${v.receivedOn}|${v.currency}`;
  const initialKey = useRef(payment ? `${payment.receivedOn}|${payment.currency}` : "");
  useEffect(() => {
    if (rateKey === initialKey.current) return;
    initialKey.current = "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v.receivedOn) || v.receivedOn > today) return;
    let live = true;
    setFetched({ key: rateKey, toBdt: null, toReporting: null, state: "loading" });
    const timer = setTimeout(async () => {
      const res = await ratesAction({ day: v.receivedOn, currency: v.currency });
      if (!live) return;
      const toBdt = res.ok ? (res.data.toBdt?.rate ?? null) : null;
      const toReporting = res.ok ? (res.data.toReporting?.rate ?? null) : null;
      setFetched({ key: rateKey, toBdt, toReporting, state: "done" });
      setV((cur) => ({
        ...cur,
        rateToBdt: cur.rateManual ? cur.rateToBdt : (toBdt ?? ""),
        rateToReporting: toReporting ?? cur.rateToReporting,
      }));
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [rateKey, v.receivedOn, v.currency, today]);

  const breakdown = useMemo(() => {
    const gross = minorOr0(v.gross, v.currency);
    const pf = minorOr0(v.platformFee, v.currency);
    const wf = minorOr0(v.withdrawalFee, v.currency);
    const bdtRate = v.currency === "BDT" ? "1" : v.rateToBdt;
    const repRate = v.currency === reporting ? "1" : v.rateToReporting || "1";
    if (gross === null || pf === null || wf === null || !gross || !isRate(bdtRate)) return null;
    if (!isRate(repRate)) return null;
    try {
      return {
        gross,
        pf,
        wf,
        ...settle({
          gross,
          platformFee: pf,
          withdrawalFee: wf,
          currency: v.currency,
          rateToBdt: parseRate(bdtRate),
          reportingCurrency: reporting,
          rateToReporting: parseRate(repRate),
        }),
      };
    } catch {
      return null;
    }
  }, [v, reporting]);

  const chooseClient = (id: string) =>
    setV((s) => ({ ...s, clientId: id, projectId: "", invoiceId: "" }));

  const chooseProject = (id: string) => {
    const proj = o.projects.find((x) => x.id === id);
    setV((s) => ({
      ...s,
      projectId: id,
      currency: proj && !s.invoiceId ? proj.currency : s.currency,
      platformFeeId: proj
        ? (platformFor(o.fees, proj.sourcePlatform)?.id ?? s.platformFeeId)
        : s.platformFeeId,
    }));
    setFeesTyped(false);
  };

  const chooseInvoice = (id: string) => {
    const inv = o.invoices.find((x) => x.id === id);
    if (!inv) return set("invoiceId", "");
    const proj = o.projects.find((x) => x.id === inv.projectId);
    setV((s) => ({
      ...s,
      invoiceId: id,
      currency: inv.currency,
      projectId: proj?.id ?? s.projectId,
      gross: s.gross || (BigInt(inv.due) > 0n ? minorToInput(BigInt(inv.due), inv.currency) : ""),
      platformFeeId: proj
        ? (platformFor(o.fees, proj.sourcePlatform)?.id ?? s.platformFeeId)
        : s.platformFeeId,
    }));
  };

  const submit = () =>
    start(async () => {
      const res = await savePaymentAction({
        id: payment?.id,
        clientId: v.clientId,
        projectId: v.projectId,
        invoiceId: v.invoiceId,
        receivedOn: v.receivedOn,
        currency: v.currency,
        gross: v.gross,
        platformFeeId: v.platformFeeId,
        withdrawalFeeId: v.withdrawalFeeId,
        platformFee: v.platformFee,
        withdrawalFee: v.withdrawalFee,
        rateToBdt: v.currency === "BDT" ? "" : v.rateToBdt,
        rateToReporting: v.currency === reporting ? "" : v.rateToReporting,
        rateManual: v.rateManual,
        method: v.method,
        note: v.note,
      });
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        toast.error(res.error);
        return;
      }
      toast.success(payment ? t.updated : t.created);
      onDone();
    });

  const id = (k: string) => `payment-${k}`;
  const fetchedNow = fetched?.key === rateKey ? fetched : null;
  const feeOptions = (kind: FeeProfile["kind"], selected: string) =>
    o.fees
      .filter((x) => x.kind === kind && (x.active || x.id === selected))
      .map((x) => (
        <option key={x.id} value={x.id}>
          {x.name} ({formatPercentBp(x.percentBp)}%)
        </option>
      ));

  return (
    <form
      className="grid gap-5"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <DialogHeader>
        <DialogTitle>{payment ? t.editTitle : t.newTitle}</DialogTitle>
        <DialogDescription className="sr-only">{t.newTitle}</DialogDescription>
      </DialogHeader>

      <div className="grid gap-6 md:grid-cols-[1fr_15rem]">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={f.client} htmlFor={id("client")} error={errors.clientId}>
            <Select
              id={id("client")}
              value={v.clientId}
              onChange={(e) => chooseClient(e.target.value)}
              aria-invalid={Boolean(errors.clientId)}
            >
              <option value="">—</option>
              {o.clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={f.receivedOn} htmlFor={id("date")} error={errors.receivedOn}>
            <Input
              id={id("date")}
              type="date"
              max={today}
              value={v.receivedOn}
              onChange={(e) => set("receivedOn", e.target.value)}
            />
          </Field>
          <Field label={f.project} htmlFor={id("project")}>
            <Select
              id={id("project")}
              value={v.projectId}
              disabled={!v.clientId}
              onChange={(e) => chooseProject(e.target.value)}
            >
              <option value="">{t.noProject}</option>
              {projects.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.title}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={f.invoice} htmlFor={id("invoice")}>
            <Select
              id={id("invoice")}
              value={v.invoiceId}
              disabled={!v.clientId || !invoices.length}
              onChange={(e) => chooseInvoice(e.target.value)}
            >
              <option value="">{t.noInvoice}</option>
              {invoices.map((x) => (
                <option key={x.id} value={x.id}>
                  {fill(t.invoiceDue, {
                    number: x.number,
                    due: formatMoney(BigInt(x.due), x.currency),
                  })}
                </option>
              ))}
            </Select>
          </Field>

          <Field label={f.gross} htmlFor={id("gross")} error={errors.gross}>
            <div className="flex gap-2">
              <Input
                id={id("gross")}
                inputMode="decimal"
                autoFocus={!payment}
                value={v.gross}
                onChange={(e) => set("gross", e.target.value)}
                aria-invalid={Boolean(errors.gross)}
              />
              <Select
                aria-label={f.currency}
                className="w-24 shrink-0"
                value={v.currency}
                disabled={Boolean(v.invoiceId)}
                onChange={(e) => set("currency", e.target.value as Currency)}
              >
                {CURRENCIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </Select>
            </div>
          </Field>
          <Field label={f.method} htmlFor={id("method")}>
            <Input
              id={id("method")}
              maxLength={60}
              placeholder={f.methodPlaceholder}
              value={v.method}
              onChange={(e) => set("method", e.target.value)}
            />
          </Field>

          <Field label={f.platformFee} htmlFor={id("pf")} error={errors.platformFee}>
            <div className="flex gap-2">
              <Select
                aria-label={`${f.platformFee}: ${messages.money.fees.title}`}
                className="w-40 shrink-0"
                value={v.platformFeeId}
                onChange={(e) => {
                  set("platformFeeId", e.target.value);
                  setFeesTyped(false);
                }}
              >
                <option value="">{t.noFeeProfile}</option>
                {feeOptions("platform", v.platformFeeId)}
              </Select>
              <Input
                id={id("pf")}
                inputMode="decimal"
                value={v.platformFee}
                onChange={(e) => {
                  setFeesTyped(true);
                  set("platformFee", e.target.value);
                }}
              />
            </div>
          </Field>
          <Field label={f.withdrawalFee} htmlFor={id("wf")} error={errors.withdrawalFee}>
            <div className="flex gap-2">
              <Select
                aria-label={`${f.withdrawalFee}: ${messages.money.fees.title}`}
                className="w-40 shrink-0"
                value={v.withdrawalFeeId}
                onChange={(e) => {
                  set("withdrawalFeeId", e.target.value);
                  setFeesTyped(false);
                }}
              >
                <option value="">{t.noFeeProfile}</option>
                {feeOptions("withdrawal", v.withdrawalFeeId)}
              </Select>
              <Input
                id={id("wf")}
                inputMode="decimal"
                value={v.withdrawalFee}
                onChange={(e) => {
                  setFeesTyped(true);
                  set("withdrawalFee", e.target.value);
                }}
              />
            </div>
          </Field>

          {v.currency === "BDT" ? (
            <p className="text-muted-foreground text-sm sm:col-span-2">{t.sameCurrency}</p>
          ) : (
            <Field
              label={f.rateToBdt}
              htmlFor={id("rate")}
              error={errors.rateToBdt}
              hint={t.rateHint}
              className="sm:col-span-2"
            >
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  id={id("rate")}
                  inputMode="decimal"
                  className="w-40"
                  value={v.rateToBdt}
                  onChange={(e) =>
                    setV((s) => ({ ...s, rateToBdt: e.target.value, rateManual: true }))
                  }
                  aria-invalid={Boolean(errors.rateToBdt)}
                />
                <span className="text-muted-foreground text-xs">
                  {v.rateManual
                    ? t.rateTyped
                    : fetchedNow?.state === "loading"
                      ? t.rateFetching
                      : fetchedNow && !fetchedNow.toBdt
                        ? t.rateFailed
                        : fill(t.rateFetched, { day: v.receivedOn })}
                </span>
                {v.rateManual && fetchedNow?.toBdt ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      setV((s) => ({ ...s, rateToBdt: fetchedNow.toBdt ?? "", rateManual: false }))
                    }
                  >
                    <RotateCcw aria-hidden /> {t.useFetched} ({fetchedNow.toBdt})
                  </Button>
                ) : null}
              </div>
            </Field>
          )}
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
          <Field label={f.note} htmlFor={id("note")} className="sm:col-span-2">
            <Input
              id={id("note")}
              maxLength={1000}
              value={v.note}
              onChange={(e) => set("note", e.target.value)}
            />
          </Field>
        </div>

        <aside
          aria-label={t.breakdown}
          className="bg-muted/40 h-fit rounded-xl border p-4 text-sm"
          aria-live="polite"
        >
          <p className="mb-3 font-medium">{t.breakdown}</p>
          {breakdown ? (
            <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1.5 tabular-nums">
              <dt>{t.gross}</dt>
              <dd className="text-right">{formatMoney(breakdown.gross, v.currency)}</dd>
              <dt className="text-muted-foreground">− {f.platformFee}</dt>
              <dd className="text-muted-foreground text-right">
                {formatMoney(breakdown.pf, v.currency)}
              </dd>
              <dt className="text-muted-foreground">− {f.withdrawalFee}</dt>
              <dd className="text-muted-foreground text-right">
                {formatMoney(breakdown.wf, v.currency)}
              </dd>
              <dt className="border-t pt-1.5">{t.net}</dt>
              <dd className="border-t pt-1.5 text-right">
                {formatMoney(breakdown.net, v.currency)}
              </dd>
              {v.currency !== "BDT" ? (
                <>
                  <dt className="text-muted-foreground">× {f.rateToBdt}</dt>
                  <dd className="text-muted-foreground text-right">{v.rateToBdt}</dd>
                </>
              ) : null}
              <dt className="border-t pt-1.5 font-semibold">{t.netBdt}</dt>
              <dd className="border-t pt-1.5 text-right font-semibold">
                {formatMoney(breakdown.netBdt, "BDT")}
              </dd>
              {reporting !== "BDT" && v.currency !== reporting ? (
                <>
                  <dt className="text-muted-foreground">{reporting}</dt>
                  <dd className="text-muted-foreground text-right">
                    {formatMoney(breakdown.netReporting, reporting)}
                  </dd>
                </>
              ) : null}
            </dl>
          ) : (
            <p className="text-muted-foreground">—</p>
          )}
        </aside>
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
