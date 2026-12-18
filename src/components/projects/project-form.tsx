"use client";

import { useEffect, useState, useTransition } from "react";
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
import { fill, messages } from "@/lib/i18n";
import { CURRENCIES, minorToInput } from "@/lib/money";
import type { ProjectInput } from "@/lib/validation/project";
import { listTemplatesAction } from "@/server/actions/templates";
import { saveProjectAction } from "@/server/actions/work";
import type { ProjectRow } from "@/server/projects";
import type { TemplateRow } from "@/server/templates";

const t = messages.projects;
const f = t.fields;

export type ClientOption = { id: string; name: string; company: string | null };
export type StatusOption = { id: string; name: string; color: string; isClosed: boolean };

type State = Required<Omit<ProjectInput, "id" | "revisionsIncluded">> & {
  revisionsIncluded: number;
};

const PLATFORMS = ["Direct", "Upwork", "Fiverr", "Contra", "LinkedIn", "Referral"];

export function ProjectFormDialog({
  open,
  onOpenChange,
  project,
  clients,
  statuses,
  defaultClientId = "",
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project: ProjectRow | null;
  clients: ClientOption[];
  statuses: StatusOption[];
  defaultClientId?: string;
  onSaved?: (id: string) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        {open ? (
          <ProjectForm
            project={project}
            clients={clients}
            statuses={statuses}
            defaultClientId={defaultClientId}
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

function ProjectForm({
  project: p,
  clients,
  statuses,
  defaultClientId,
  onDone,
  onCancel,
}: {
  project: ProjectRow | null;
  clients: ClientOption[];
  statuses: StatusOption[];
  defaultClientId: string;
  onDone: (id: string) => void;
  onCancel: () => void;
}) {
  const [pending, start] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [v, setV] = useState<State>({
    clientId: p?.clientId ?? defaultClientId,
    title: p?.title ?? "",
    serviceType: p?.serviceType ?? "",
    pricingType: p?.pricingType ?? "fixed",
    value: p ? minorToInput(p.valueMinor, p.currency) : "",
    hourlyRate: p ? minorToInput(p.hourlyRateMinor, p.currency) : "",
    extraRevisionPrice: p ? minorToInput(p.extraRevisionPriceMinor, p.currency) : "",
    currency: p?.currency ?? "USD",
    statusId: p ? (p.statusId ?? "") : (statuses.find((s) => !s.isClosed)?.id ?? ""),
    startDate: p?.startDate ?? "",
    deadline: p?.deadline ?? "",
    paymentDueDate: p?.paymentDueDate ?? "",
    revisionsIncluded: p?.revisionsIncluded ?? 2,
    description: p?.description ?? "",
    sourcePlatform: p?.sourcePlatform ?? "",
    templateId: "",
  });
  // New projects can start from a template (loaded when the form opens).
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  useEffect(() => {
    if (p) return;
    let live = true;
    void listTemplatesAction().then((res) => {
      if (live && res.ok) setTemplates(res.data);
    });
    return () => {
      live = false;
    };
  }, [p]);
  const chosen = templates.find((x) => x.id === v.templateId);
  const applyTemplate = (templateId: string) => {
    const tpl = templates.find((x) => x.id === templateId);
    setV((prev) =>
      tpl
        ? {
            ...prev,
            templateId,
            title: prev.title || tpl.name,
            serviceType: tpl.serviceType ?? "",
            pricingType: tpl.pricingType,
            currency: tpl.currency,
            value: minorToInput(tpl.valueMinor, tpl.currency),
            hourlyRate: minorToInput(tpl.hourlyRateMinor, tpl.currency),
            extraRevisionPrice: minorToInput(tpl.extraRevisionPriceMinor, tpl.currency),
            revisionsIncluded: tpl.revisionsIncluded,
            description: tpl.description ?? "",
          }
        : { ...prev, templateId: "" },
    );
  };
  const set = <K extends keyof State>(k: K, value: State[K]) => {
    setV((prev) => ({ ...prev, [k]: value }));
    setErrors((prev) => ({ ...prev, [k]: "" }));
  };

  const submit = () =>
    start(async () => {
      const res = await saveProjectAction({ ...v, id: p?.id });
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        toast.error(res.error);
        return;
      }
      toast.success(p ? t.updated : t.created);
      onDone(res.data);
    });

  const id = (k: string) => `project-${k}`;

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
        <DialogTitle>{p ? t.editTitle : t.newTitle}</DialogTitle>
        <DialogDescription className="sr-only">{p ? t.editTitle : t.newTitle}</DialogDescription>
      </DialogHeader>
      <div className="grid gap-4 sm:grid-cols-2">
        {!p && templates.length ? (
          <Field
            label={messages.templates.fromTemplate}
            htmlFor={id("template")}
            className="sm:col-span-2"
            hint={
              chosen
                ? fill(messages.templates.willAdd, {
                    tasks: chosen.tasks.length,
                    items: chosen.checklist.length,
                  })
                : undefined
            }
          >
            <Select
              id={id("template")}
              value={v.templateId}
              onChange={(e) => applyTemplate(e.target.value)}
            >
              <option value="">{messages.templates.noTemplate}</option>
              {templates.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        <Field label={f.title} htmlFor={id("title")} error={errors.title} className="sm:col-span-2">
          <Input
            id={id("title")}
            autoFocus
            maxLength={160}
            value={v.title}
            onChange={(e) => set("title", e.target.value)}
            aria-invalid={Boolean(errors.title)}
          />
        </Field>
        <Field label={f.clientId} htmlFor={id("client")} error={errors.clientId}>
          <Select
            id={id("client")}
            value={v.clientId}
            onChange={(e) => set("clientId", e.target.value)}
            aria-invalid={Boolean(errors.clientId)}
          >
            <option value="">—</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.company && c.company !== c.name ? ` · ${c.company}` : ""}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={f.statusId} htmlFor={id("status")}>
          <Select
            id={id("status")}
            value={v.statusId}
            onChange={(e) => set("statusId", e.target.value)}
          >
            <option value="">{t.noStatus}</option>
            {statuses.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={f.serviceType} htmlFor={id("service")}>
          <Input
            id={id("service")}
            maxLength={80}
            placeholder="Tracking setup, Ads management…"
            value={v.serviceType}
            onChange={(e) => set("serviceType", e.target.value)}
          />
        </Field>
        <Field label={f.sourcePlatform} htmlFor={id("platform")}>
          <Input
            id={id("platform")}
            list="project-platforms"
            maxLength={60}
            value={v.sourcePlatform}
            onChange={(e) => set("sourcePlatform", e.target.value)}
          />
          <datalist id="project-platforms">
            {PLATFORMS.map((x) => (
              <option key={x} value={x} />
            ))}
          </datalist>
        </Field>
        <Field label={f.pricingType} htmlFor={id("pricing")}>
          <Select
            id={id("pricing")}
            value={v.pricingType}
            onChange={(e) => set("pricingType", e.target.value as State["pricingType"])}
          >
            {(["fixed", "hourly", "retainer"] as const).map((x) => (
              <option key={x} value={x}>
                {t.pricing[x]}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label={v.pricingType === "hourly" ? f.hourlyRate : f.value}
          htmlFor={id("value")}
          error={errors.value ?? errors.hourlyRate}
        >
          <div className="flex gap-2">
            <Input
              id={id("value")}
              inputMode="decimal"
              placeholder="0.00"
              value={v.pricingType === "hourly" ? v.hourlyRate : v.value}
              onChange={(e) =>
                set(v.pricingType === "hourly" ? "hourlyRate" : "value", e.target.value)
              }
            />
            <Select
              aria-label={f.currency}
              className="w-24 shrink-0"
              value={v.currency}
              onChange={(e) => set("currency", e.target.value as State["currency"])}
            >
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </div>
        </Field>
        <Field label={f.startDate} htmlFor={id("start")}>
          <Input
            id={id("start")}
            type="date"
            value={v.startDate}
            onChange={(e) => set("startDate", e.target.value)}
          />
        </Field>
        <Field label={f.deadline} htmlFor={id("deadline")} error={errors.deadline}>
          <Input
            id={id("deadline")}
            type="date"
            value={v.deadline}
            onChange={(e) => set("deadline", e.target.value)}
          />
        </Field>
        <Field label={f.paymentDueDate} htmlFor={id("paydue")}>
          <Input
            id={id("paydue")}
            type="date"
            value={v.paymentDueDate}
            onChange={(e) => set("paymentDueDate", e.target.value)}
          />
        </Field>
        <Field label={f.revisionsIncluded} htmlFor={id("revisions")}>
          <Input
            id={id("revisions")}
            type="number"
            min={0}
            max={99}
            value={v.revisionsIncluded}
            onChange={(e) => set("revisionsIncluded", Number(e.target.value))}
          />
        </Field>
        <Field
          label={fill(f.extraRevisionPrice, { currency: v.currency })}
          htmlFor={id("extra-rev")}
          error={errors.extraRevisionPrice}
          hint={f.extraRevisionPriceHint}
        >
          <Input
            id={id("extra-rev")}
            inputMode="decimal"
            value={v.extraRevisionPrice}
            onChange={(e) => set("extraRevisionPrice", e.target.value)}
          />
        </Field>
        <Field label={f.description} htmlFor={id("description")} className="sm:col-span-2">
          <Textarea
            id={id("description")}
            rows={3}
            maxLength={4000}
            value={v.description}
            onChange={(e) => set("description", e.target.value)}
          />
        </Field>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          {messages.common.cancel}
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? messages.common.saving : messages.common.save}
        </Button>
      </DialogFooter>
    </form>
  );
}
