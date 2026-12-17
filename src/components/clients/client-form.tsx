"use client";

import { AlertTriangle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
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
import { Field, Select, Textarea } from "@/components/ui/misc";
import { STAGES, stageLabel } from "@/config/stages";
import { COUNTRIES, countryName, countryTimezones, defaultTimezone, flag } from "@/lib/countries";
import type { DuplicateMatch } from "@/lib/duplicates";
import { toLocalInput } from "@/lib/format";
import { fill, messages } from "@/lib/i18n";
import { CURRENCIES, minorToInput } from "@/lib/money";
import { parsePhone, phoneCountryMismatch } from "@/lib/phone";
import type { ClientInput } from "@/lib/validation/client";
import { saveClientAction } from "@/server/actions/clients";
import type { ClientRow } from "@/server/clients";

const t = messages.clients;
const f = t.fields;

type State = Required<Omit<ClientInput, "id" | "confirmDuplicates">>;

function initialState(c: ClientRow | null, stage?: State["stage"]): State {
  return {
    name: c?.name ?? "",
    company: c?.company ?? "",
    website: c?.website ?? "",
    email: c?.email ?? "",
    phone: c?.phone ?? "",
    phonePick: c?.phoneCountry ?? c?.country ?? "",
    country: c?.country ?? "",
    timezone: c?.timezone ?? "",
    leadSourceId: c?.leadSourceId ?? "",
    stage: c?.stage ?? stage ?? "new_lead",
    lostReason: c?.lostReason ?? "",
    expectedValue: c?.expectedCurrency ? minorToInput(c.expectedMinor, c.expectedCurrency) : "",
    expectedCurrency: c?.expectedCurrency ?? "USD",
    nextFollowUpAt: toLocalInput(c?.nextFollowUpAt),
    tags: c?.tags.join(", ") ?? "",
  };
}

export function ClientFormDialog({
  open,
  onOpenChange,
  client,
  leadSources,
  defaultStage,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  client: ClientRow | null;
  leadSources: { id: string; name: string }[];
  defaultStage?: State["stage"];
  onSaved?: (id: string) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        {/* Remount per open so the form starts from the current client. */}
        {open ? (
          <ClientForm
            client={client}
            leadSources={leadSources}
            defaultStage={defaultStage}
            onDone={(id) => {
              onOpenChange(false);
              onSaved?.(id);
            }}
            onCancel={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function ClientForm({
  client,
  leadSources,
  defaultStage,
  onDone,
  onCancel,
}: {
  client: ClientRow | null;
  leadSources: { id: string; name: string }[];
  defaultStage?: State["stage"];
  onDone: (id: string) => void;
  onCancel: () => void;
}) {
  const router = useRouter();
  const [v, setV] = useState<State>(() => initialState(client, defaultStage));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [duplicates, setDuplicates] = useState<DuplicateMatch[]>([]);
  const [pending, start] = useTransition();

  const set = <K extends keyof State>(key: K, value: State[K]) => {
    setV((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: "" }));
    if (key === "email" || key === "phone" || key === "company") setDuplicates([]);
  };

  // Live check: the phone's country vs the client's country.
  const phone = useMemo(
    () => parsePhone(v.phone, v.phonePick || v.country),
    [v.phone, v.phonePick, v.country],
  );
  const mismatch = phone && v.country ? phoneCountryMismatch(phone, v.country) : false;

  const zones = countryTimezones(v.country);
  const zoneOptions = v.timezone && !zones.includes(v.timezone) ? [...zones, v.timezone] : zones;
  const autoZone = defaultTimezone(v.country);

  const submit = (confirmDuplicates: boolean) =>
    start(async () => {
      const res = await saveClientAction({ ...v, id: client?.id, confirmDuplicates });
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        toast.error(res.error);
        return;
      }
      if (!res.data.saved) {
        setDuplicates(res.data.duplicates);
        return;
      }
      toast.success(client ? t.updated : t.created);
      router.refresh();
      onDone(res.data.id);
    });

  const id = (k: string) => `client-${k}`;

  return (
    <form
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        submit(false);
      }}
      noValidate
    >
      <DialogHeader>
        <DialogTitle>{client ? t.editTitle : t.newTitle}</DialogTitle>
        <DialogDescription className="sr-only">
          {client ? t.editTitle : t.newTitle}
        </DialogDescription>
      </DialogHeader>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={f.name} htmlFor={id("name")} error={errors.name}>
          <Input
            id={id("name")}
            autoFocus
            required
            maxLength={120}
            value={v.name}
            onChange={(e) => set("name", e.target.value)}
            aria-invalid={Boolean(errors.name)}
          />
        </Field>
        <Field label={f.company} htmlFor={id("company")} error={errors.company}>
          <Input
            id={id("company")}
            maxLength={160}
            value={v.company}
            onChange={(e) => set("company", e.target.value)}
          />
        </Field>

        <Field label={f.email} htmlFor={id("email")} error={errors.email}>
          <Input
            id={id("email")}
            type="email"
            inputMode="email"
            autoComplete="off"
            value={v.email}
            onChange={(e) => set("email", e.target.value)}
            aria-invalid={Boolean(errors.email)}
          />
        </Field>
        <Field label={f.phone} htmlFor={id("phone")} error={errors.phone}>
          <div className="flex gap-2">
            <Select
              aria-label={t.pickCountry}
              className="w-28 shrink-0"
              value={v.phonePick}
              onChange={(e) => set("phonePick", e.target.value)}
            >
              <option value="">+…</option>
              {COUNTRIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {flag(c.code)} {c.dial} {c.name}
                </option>
              ))}
            </Select>
            <Input
              id={id("phone")}
              type="tel"
              inputMode="tel"
              value={v.phone}
              onChange={(e) => set("phone", e.target.value)}
              aria-invalid={Boolean(errors.phone)}
            />
          </div>
        </Field>

        <Field label={f.country} htmlFor={id("country")} error={errors.country}>
          <Select
            id={id("country")}
            value={v.country}
            onChange={(e) => {
              set("country", e.target.value);
              if (!v.phone) set("phonePick", e.target.value);
            }}
          >
            <option value="">{messages.common.none}</option>
            {COUNTRIES.map((c) => (
              <option key={c.code} value={c.code}>
                {flag(c.code)} {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={f.timezone} htmlFor={id("timezone")}>
          <Select
            id={id("timezone")}
            value={v.timezone}
            onChange={(e) => set("timezone", e.target.value)}
          >
            <option value="">
              {autoZone ? fill(t.timezoneAuto, { tz: autoZone }) : messages.common.none}
            </option>
            {zoneOptions.map((z) => (
              <option key={z} value={z}>
                {z}
              </option>
            ))}
          </Select>
        </Field>

        {mismatch && phone ? (
          <p
            role="alert"
            className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-900 sm:col-span-2 dark:text-amber-200"
          >
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            {fill(t.phoneMismatch, {
              phoneCountry: phone.country ? countryName(phone.country) : `+${phone.callingCode}`,
              country: countryName(v.country),
            })}
          </p>
        ) : null}

        <Field label={f.website} htmlFor={id("website")} error={errors.website}>
          <Input
            id={id("website")}
            inputMode="url"
            placeholder="example.com"
            value={v.website}
            onChange={(e) => set("website", e.target.value)}
            aria-invalid={Boolean(errors.website)}
          />
        </Field>
        <Field label={f.leadSourceId} htmlFor={id("source")}>
          <Select
            id={id("source")}
            value={v.leadSourceId}
            onChange={(e) => set("leadSourceId", e.target.value)}
          >
            <option value="">{messages.common.none}</option>
            {leadSources.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>

        <Field label={f.stage} htmlFor={id("stage")}>
          <Select
            id={id("stage")}
            value={v.stage}
            onChange={(e) => set("stage", e.target.value as State["stage"])}
          >
            {STAGES.map((s) => (
              <option key={s} value={s}>
                {stageLabel(s)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={f.expectedValue} htmlFor={id("expected")} error={errors.expectedValue}>
          <div className="flex gap-2">
            <Input
              id={id("expected")}
              inputMode="decimal"
              placeholder="0.00"
              value={v.expectedValue}
              onChange={(e) => set("expectedValue", e.target.value)}
              aria-invalid={Boolean(errors.expectedValue)}
            />
            <Select
              aria-label={f.expectedCurrency}
              className="w-24 shrink-0"
              value={v.expectedCurrency}
              onChange={(e) => set("expectedCurrency", e.target.value as State["expectedCurrency"])}
            >
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </div>
        </Field>

        {v.stage === "lost" ? (
          <Field
            label={f.lostReason}
            htmlFor={id("lost")}
            error={errors.lostReason}
            className="sm:col-span-2"
          >
            <Textarea
              id={id("lost")}
              rows={2}
              maxLength={300}
              placeholder={t.lostReasonPlaceholder}
              value={v.lostReason}
              onChange={(e) => set("lostReason", e.target.value)}
              aria-invalid={Boolean(errors.lostReason)}
            />
          </Field>
        ) : null}

        <Field label={f.nextFollowUpAt} htmlFor={id("follow")} error={errors.nextFollowUpAt}>
          <Input
            id={id("follow")}
            type="datetime-local"
            value={v.nextFollowUpAt}
            onChange={(e) => set("nextFollowUpAt", e.target.value)}
          />
        </Field>
        <Field label={f.tags} htmlFor={id("tags")} hint={t.tagsHint} error={errors.tags}>
          <Input id={id("tags")} value={v.tags} onChange={(e) => set("tags", e.target.value)} />
        </Field>
      </div>

      {duplicates.length ? (
        <div
          role="alert"
          className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm"
        >
          <p className="flex items-center gap-2 font-medium text-amber-900 dark:text-amber-200">
            <AlertTriangle className="size-4" aria-hidden /> {t.duplicateTitle}
          </p>
          <p className="text-muted-foreground mt-1">{t.duplicateBody}</p>
          <ul className="mt-2 space-y-1">
            {duplicates.map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-2">
                <span>
                  <span className="font-medium">{d.name}</span>{" "}
                  <span className="text-muted-foreground">
                    ({d.reasons.map((r) => t.duplicateReasons[r]).join(", ")})
                  </span>
                </span>
                <Button asChild size="sm" variant="outline">
                  <Link href={`/clients/${d.id}`}>{t.openExisting}</Link>
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          {messages.common.cancel}
        </Button>
        {duplicates.length ? (
          <Button type="button" variant="secondary" disabled={pending} onClick={() => submit(true)}>
            {t.saveAnyway}
          </Button>
        ) : null}
        <Button type="submit" disabled={pending || duplicates.length > 0}>
          {pending ? messages.common.saving : messages.common.save}
        </Button>
      </DialogFooter>
    </form>
  );
}
