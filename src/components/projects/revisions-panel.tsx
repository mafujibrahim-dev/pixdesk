"use client";

import { AlertTriangle, Pencil, Plus, ReceiptText, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { toast } from "sonner";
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
import { Input } from "@/components/ui/input";
import { Badge, Field, Textarea } from "@/components/ui/misc";
import { formatDate } from "@/lib/format";
import { fill, messages } from "@/lib/i18n";
import { formatMoney, minorToInput, type Currency } from "@/lib/money";
import type { revisionStatus } from "@/lib/revisions";
import { billRevisionAction, saveRevisionAction } from "@/server/actions/revisions";
import type { RevisionRow } from "@/server/revisions";

const t = messages.revisions;

type Status = ReturnType<typeof revisionStatus>;
type Project = {
  id: string;
  clientName: string;
  currency: Currency;
  extraRevisionPriceMinor: string | null;
};

/** One-line summary: "2 of 3 included used", with the last-one / over warnings. */
export function RevisionStatusLine({ status: st }: { status: Status }) {
  const warn = st.lastOne
    ? t.lastOne
    : st.over
      ? fill(t.over, { n: st.used - st.included })
      : st.atLimit && st.included > 0
        ? t.atLimit
        : null;
  return (
    <div className="text-sm">
      <p className="font-medium">
        {st.included ? fill(t.status, { used: st.used, included: st.included }) : t.statusNone}
      </p>
      {warn ? (
        <p className="mt-0.5 flex items-center gap-1.5 text-amber-700 dark:text-amber-300">
          <AlertTriangle className="size-4 shrink-0" aria-hidden /> {warn}
        </p>
      ) : null}
    </div>
  );
}

export function RevisionsPanel({
  project,
  revisions,
  status,
  today,
}: {
  project: Project;
  revisions: RevisionRow[];
  status: Status;
  today: string;
}) {
  const remove = useDelete();
  const [form, setForm] = useState<{ revision?: RevisionRow } | null>(null);
  const [billing, setBilling] = useState<RevisionRow | null>(null);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <RevisionStatusLine status={status} />
        <Button size="sm" onClick={() => setForm({})}>
          <Plus /> {t.add}
        </Button>
      </div>
      {revisions.length ? (
        <ol className="divide-y rounded-lg border">
          {revisions.map((r) => (
            <li key={r.id} className="group flex flex-wrap items-center gap-x-3 gap-y-1 p-3">
              <span className="text-muted-foreground w-10 text-sm tabular-nums">
                {r.n ? fill(t.number, { n: r.n }) : "—"}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm break-words">{r.description}</p>
                <p className="text-muted-foreground text-xs">{formatDate(r.requestedOn)}</p>
              </div>
              {!r.countsAgainstIncluded ? <Badge>{t.free}</Badge> : null}
              {r.billed ? (
                <Link href={`/invoices/${r.billed.invoiceId}`}>
                  <Badge tone="green">{fill(t.billed, { number: r.billed.number })}</Badge>
                </Link>
              ) : r.extra ? (
                <>
                  <Badge tone="amber">{t.extra}</Badge>
                  <Button size="sm" variant="outline" onClick={() => setBilling(r)}>
                    <ReceiptText /> {t.bill}
                  </Button>
                </>
              ) : null}
              <div className="flex gap-1 opacity-60 group-hover:opacity-100">
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-7"
                  aria-label={t.editTitle}
                  onClick={() => setForm({ revision: r })}
                >
                  <Pencil className="size-3.5" />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-7"
                  aria-label={messages.common.delete}
                  onClick={() =>
                    remove({ type: "revision", id: r.id, label: r.description.slice(0, 40) })
                  }
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <div className="text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm">
          <p>{t.empty}</p>
          <Button className="mt-3" size="sm" variant="outline" onClick={() => setForm({})}>
            <Plus /> {t.add}
          </Button>
        </div>
      )}
      <RevisionDialog
        open={form !== null}
        onOpenChange={(o) => !o && setForm(null)}
        projectId={project.id}
        revision={form?.revision}
        today={today}
      />
      <BillRevisionDialog revision={billing} project={project} onClose={() => setBilling(null)} />
    </div>
  );
}

export function RevisionDialog({
  open,
  onOpenChange,
  projectId,
  revision,
  initialDescription,
  today,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  revision?: RevisionRow;
  initialDescription?: string;
  today: string;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {open ? (
          <RevisionForm
            projectId={projectId}
            revision={revision}
            initialDescription={initialDescription}
            today={today}
            onDone={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function RevisionForm({
  projectId,
  revision: r,
  initialDescription,
  today,
  onDone,
}: {
  projectId: string;
  revision?: RevisionRow;
  initialDescription?: string;
  today: string;
  onDone: () => void;
}) {
  const [v, setV] = useState({
    requestedOn: r?.requestedOn ?? today,
    description: r?.description ?? initialDescription?.slice(0, 500) ?? "",
    countsAgainstIncluded: r?.countsAgainstIncluded ?? true,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();

  const submit = () =>
    start(async () => {
      const res = await saveRevisionAction({ id: r?.id, projectId, ...v });
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        toast.error(res.error);
        return;
      }
      toast.success(t.saved);
      onDone();
    });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <DialogHeader>
        <DialogTitle>{r ? t.editTitle : t.newTitle}</DialogTitle>
      </DialogHeader>
      <div className="my-4 grid gap-4">
        <Field label={t.description} htmlFor="rev-desc" error={errors.description}>
          <Textarea
            id="rev-desc"
            rows={3}
            maxLength={500}
            autoFocus
            value={v.description}
            onChange={(e) => setV({ ...v, description: e.target.value })}
          />
        </Field>
        <Field label={t.requestedOn} htmlFor="rev-date" error={errors.requestedOn}>
          <Input
            id="rev-date"
            type="date"
            value={v.requestedOn}
            onChange={(e) => setV({ ...v, requestedOn: e.target.value })}
          />
        </Field>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="accent-primary mt-0.5 size-4"
            checked={v.countsAgainstIncluded}
            onChange={(e) => setV({ ...v, countsAgainstIncluded: e.target.checked })}
          />
          <span>
            {t.counts}
            <span className="text-muted-foreground block text-xs">{t.countsHint}</span>
          </span>
        </label>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          {messages.common.cancel}
        </Button>
        <Button type="submit" disabled={pending}>
          {messages.common.save}
        </Button>
      </DialogFooter>
    </form>
  );
}

function BillRevisionDialog({
  revision,
  project,
  onClose,
}: {
  revision: RevisionRow | null;
  project: Project;
  onClose: () => void;
}) {
  const [price, setPrice] = useState("");
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const saved = project.extraRevisionPriceMinor;

  const submit = () =>
    start(async () => {
      if (!revision) return;
      const res = await billRevisionAction({ id: revision.id, price: saved ? "" : price });
      if (!res.ok) {
        setError(res.fieldErrors?.price ?? res.error);
        toast.error(res.error);
        return;
      }
      onClose();
      toast.success(fill(t.addedTo, { number: res.data.number }), {
        action: {
          label: messages.hourly.openInvoice,
          onClick: () => window.location.assign(`/invoices/${res.data.invoiceId}`),
        },
      });
    });

  return (
    <Dialog
      open={revision !== null}
      onOpenChange={(o) => {
        if (!o) onClose();
        setError(undefined);
        setPrice("");
      }}
    >
      <DialogContent className="sm:max-w-md">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t.billTitle}</DialogTitle>
            <DialogDescription>
              {fill(t.billHint, { client: project.clientName, currency: project.currency })}
            </DialogDescription>
          </DialogHeader>
          <div className="my-4 grid gap-3">
            <p className="text-sm break-words">
              {revision?.n ? `${fill(t.number, { n: revision.n })} · ` : ""}
              {revision?.description}
            </p>
            {saved ? (
              <p className="text-sm font-medium tabular-nums">
                {formatMoney(BigInt(saved), project.currency)}
              </p>
            ) : (
              <Field
                label={fill(t.price, { currency: project.currency })}
                htmlFor="rev-price"
                error={error}
                hint={t.priceHint}
              >
                <Input
                  id="rev-price"
                  inputMode="decimal"
                  autoFocus
                  value={price}
                  placeholder={minorToInput(null, project.currency)}
                  onChange={(e) => setPrice(e.target.value)}
                />
              </Field>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {messages.common.cancel}
            </Button>
            <Button type="submit" disabled={pending}>
              {t.bill}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
