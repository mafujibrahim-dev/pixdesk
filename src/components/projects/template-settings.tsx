"use client";

import { LayoutTemplate, Pencil, Plus, Trash2, X } from "lucide-react";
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
import { Field, Select, Textarea } from "@/components/ui/misc";
import { PRIORITIES, type Priority } from "@/config/stages";
import { fill, messages } from "@/lib/i18n";
import { CURRENCIES, formatMoney, minorToInput, type Currency } from "@/lib/money";
import type { TemplateTask } from "@/lib/templates";
import { saveTemplateAction } from "@/server/actions/templates";
import type { TemplateRow } from "@/server/templates";

const t = messages.templates;
const pf = messages.projects.fields;

export function TemplateSettings({ templates }: { templates: TemplateRow[] }) {
  const remove = useDelete();
  const [editing, setEditing] = useState<{ template?: TemplateRow } | null>(null);

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button size="sm" onClick={() => setEditing({})}>
          <Plus /> {t.add}
        </Button>
      </div>
      {templates.length ? (
        <ul className="grid gap-3 md:grid-cols-2">
          {templates.map((x) => {
            const amount = x.pricingType === "hourly" ? x.hourlyRateMinor : x.valueMinor;
            return (
              <li key={x.id} className="bg-card group space-y-1 rounded-xl border p-4">
                <div className="flex items-start gap-2">
                  <LayoutTemplate
                    className="text-muted-foreground mt-0.5 size-4 shrink-0"
                    aria-hidden
                  />
                  <p className="min-w-0 flex-1 font-medium break-words">{x.name}</p>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="size-7"
                    aria-label={`${t.editTitle}: ${x.name}`}
                    onClick={() => setEditing({ template: x })}
                  >
                    <Pencil className="size-3.5" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="size-7"
                    aria-label={`${messages.common.delete}: ${x.name}`}
                    onClick={() => remove({ type: "template", id: x.id, label: x.name })}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
                <p className="text-muted-foreground text-sm">
                  {[
                    x.serviceType,
                    amount
                      ? `${formatMoney(BigInt(amount), x.currency)}${x.pricingType === "hourly" ? "/h" : ""}`
                      : null,
                    messages.projects.pricing[x.pricingType],
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                <p className="text-muted-foreground text-xs">
                  {fill(t.counts, { tasks: x.tasks.length, items: x.checklist.length })}
                </p>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="text-muted-foreground rounded-xl border border-dashed p-8 text-center text-sm">
          <p>{t.empty}</p>
          <Button className="mt-3" size="sm" variant="outline" onClick={() => setEditing({})}>
            <Plus /> {t.add}
          </Button>
        </div>
      )}
      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto">
          {editing ? (
            <TemplateForm template={editing.template} onDone={() => setEditing(null)} />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

type TaskLine = TemplateTask & { key: number };
let nextKey = 1;

function TemplateForm({ template: x, onDone }: { template?: TemplateRow; onDone: () => void }) {
  const [v, setV] = useState(() => ({
    name: x?.name ?? "",
    serviceType: x?.serviceType ?? "",
    pricingType: x?.pricingType ?? ("fixed" as TemplateRow["pricingType"]),
    currency: x?.currency ?? ("USD" as Currency),
    value: x ? minorToInput(x.valueMinor, x.currency) : "",
    hourlyRate: x ? minorToInput(x.hourlyRateMinor, x.currency) : "",
    revisionsIncluded: x?.revisionsIncluded ?? 2,
    extraRevisionPrice: x ? minorToInput(x.extraRevisionPriceMinor, x.currency) : "",
    description: x?.description ?? "",
  }));
  const [tasks, setTasks] = useState<TaskLine[]>(
    () => x?.tasks.map((task) => ({ ...task, key: nextKey++ })) ?? [],
  );
  const [checklist, setChecklist] = useState<{ key: number; text: string }[]>(
    () => x?.checklist.map((text) => ({ key: nextKey++, text })) ?? [],
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const set = <K extends keyof typeof v>(k: K, value: (typeof v)[K]) =>
    setV((prev) => ({ ...prev, [k]: value }));
  const setTask = (key: number, patch: Partial<TemplateTask>) =>
    setTasks((all) => all.map((task) => (task.key === key ? { ...task, ...patch } : task)));

  const submit = () =>
    start(async () => {
      const res = await saveTemplateAction({
        id: x?.id,
        ...v,
        tasks: tasks
          .filter((task) => task.title.trim())
          .map(({ title, priority, dueAfterDays }) => ({ title, priority, dueAfterDays })),
        checklist: checklist.map((c) => c.text).filter((c) => c.trim()),
      });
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
      className="grid gap-5"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <DialogHeader>
        <DialogTitle>{x ? t.editTitle : t.newTitle}</DialogTitle>
        <DialogDescription className="sr-only">{x ? t.editTitle : t.newTitle}</DialogDescription>
      </DialogHeader>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t.name} htmlFor="tpl-name" error={errors.name} className="sm:col-span-2">
          <Input
            id="tpl-name"
            autoFocus
            maxLength={120}
            value={v.name}
            onChange={(e) => set("name", e.target.value)}
          />
        </Field>
        <Field label={pf.serviceType} htmlFor="tpl-service">
          <Input
            id="tpl-service"
            maxLength={80}
            value={v.serviceType}
            onChange={(e) => set("serviceType", e.target.value)}
          />
        </Field>
        <Field label={pf.pricingType} htmlFor="tpl-pricing">
          <Select
            id="tpl-pricing"
            value={v.pricingType}
            onChange={(e) => set("pricingType", e.target.value as TemplateRow["pricingType"])}
          >
            {(["fixed", "hourly", "retainer"] as const).map((p) => (
              <option key={p} value={p}>
                {messages.projects.pricing[p]}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label={v.pricingType === "hourly" ? pf.hourlyRate : pf.value}
          htmlFor="tpl-amount"
          error={errors.value ?? errors.hourlyRate}
        >
          <div className="flex gap-2">
            <Input
              id="tpl-amount"
              inputMode="decimal"
              value={v.pricingType === "hourly" ? v.hourlyRate : v.value}
              onChange={(e) =>
                set(v.pricingType === "hourly" ? "hourlyRate" : "value", e.target.value)
              }
            />
            <Select
              className="w-28 shrink-0"
              aria-label={pf.currency}
              value={v.currency}
              onChange={(e) => set("currency", e.target.value as Currency)}
            >
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </div>
        </Field>
        <Field label={pf.revisionsIncluded} htmlFor="tpl-revisions">
          <Input
            id="tpl-revisions"
            type="number"
            min={0}
            max={99}
            value={v.revisionsIncluded}
            onChange={(e) => set("revisionsIncluded", Number(e.target.value))}
          />
        </Field>
        <Field
          label={fill(pf.extraRevisionPrice, { currency: v.currency })}
          htmlFor="tpl-extra"
          error={errors.extraRevisionPrice}
        >
          <Input
            id="tpl-extra"
            inputMode="decimal"
            value={v.extraRevisionPrice}
            onChange={(e) => set("extraRevisionPrice", e.target.value)}
          />
        </Field>
        <Field label={pf.description} htmlFor="tpl-desc" className="sm:col-span-2">
          <Textarea
            id="tpl-desc"
            rows={2}
            maxLength={4000}
            value={v.description}
            onChange={(e) => set("description", e.target.value)}
          />
        </Field>
      </div>

      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-medium">{t.tasks}</legend>
        {errors.tasks ? <p className="text-destructive text-sm">{errors.tasks}</p> : null}
        {tasks.map((task, n) => (
          <div key={task.key} className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
            <Input
              className="min-w-0 flex-1"
              aria-label={`${t.taskTitle} ${n + 1}`}
              maxLength={200}
              value={task.title}
              onChange={(e) => setTask(task.key, { title: e.target.value })}
            />
            <Select
              className="w-32 shrink-0"
              aria-label={`${messages.tasks.priority} ${n + 1}`}
              value={task.priority}
              onChange={(e) => setTask(task.key, { priority: e.target.value as Priority })}
            >
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {messages.tasks.priorities[p]}
                </option>
              ))}
            </Select>
            <Input
              className="w-20 shrink-0"
              type="number"
              min={0}
              max={365}
              aria-label={`${t.dueAfter} ${n + 1}`}
              title={t.dueAfter}
              value={task.dueAfterDays}
              onChange={(e) => setTask(task.key, { dueAfterDays: Number(e.target.value) })}
            />
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label={fill(t.removeTask, { n: n + 1 })}
              onClick={() => setTasks((all) => all.filter((y) => y.key !== task.key))}
            >
              <X />
            </Button>
          </div>
        ))}
        <div className="flex items-center justify-between gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={tasks.length >= 60}
            onClick={() =>
              setTasks((all) => [
                ...all,
                {
                  key: nextKey++,
                  title: "",
                  priority: "medium",
                  dueAfterDays: all.at(-1)?.dueAfterDays ?? 0,
                },
              ])
            }
          >
            <Plus /> {t.addTask}
          </Button>
          {tasks.length ? (
            <span className="text-muted-foreground text-xs">{t.dueAfter}</span>
          ) : null}
        </div>
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-medium">{t.checklist}</legend>
        {checklist.map((c, n) => (
          <div key={c.key} className="flex items-center gap-2">
            <Input
              aria-label={`${t.checklistItem} ${n + 1}`}
              maxLength={300}
              value={c.text}
              onChange={(e) =>
                setChecklist((all) =>
                  all.map((y) => (y.key === c.key ? { ...y, text: e.target.value } : y)),
                )
              }
            />
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label={fill(t.removeItem, { n: n + 1 })}
              onClick={() => setChecklist((all) => all.filter((y) => y.key !== c.key))}
            >
              <X />
            </Button>
          </div>
        ))}
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={checklist.length >= 60}
          onClick={() => setChecklist((all) => [...all, { key: nextKey++, text: "" }])}
        >
          <Plus /> {t.addItem}
        </Button>
      </fieldset>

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
