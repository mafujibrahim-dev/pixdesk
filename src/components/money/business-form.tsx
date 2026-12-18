"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, Select, Textarea } from "@/components/ui/misc";
import { fill, messages } from "@/lib/i18n";
import { saveBusinessAction } from "@/server/actions/money";
import type { BusinessSettings, PaymentProfile } from "@/server/money-settings";

const t = messages.money.business;

export function BusinessForm({
  initial,
  profiles,
  year,
}: {
  initial: BusinessSettings;
  profiles: PaymentProfile[];
  /** Current Dhaka year, for the numbering example. */
  year: string;
}) {
  const [v, setV] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const set = <K extends keyof BusinessSettings>(k: K, value: BusinessSettings[K]) =>
    setV((o) => ({ ...o, [k]: value }));

  const submit = () =>
    start(async () => {
      const res = await saveBusinessAction({
        businessName: v.businessName,
        businessEmail: v.businessEmail,
        businessWebsite: v.businessWebsite,
        businessAddress: v.businessAddress,
        logoUrl: v.logoUrl,
        taxId: v.taxId,
        invoicePrefix: v.invoicePrefix.toUpperCase(),
        invoiceDueDays: v.invoiceDueDays,
        workHoursPerDay: v.workHoursPerDay,
        invoiceFooter: v.invoiceFooter,
        defaultPaymentProfileId: v.defaultPaymentProfileId,
      });
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        toast.error(res.error);
        return;
      }
      setErrors({});
      toast.success(t.saved);
    });

  const example = `${(v.invoicePrefix || "PIX").toUpperCase()}-${year}-001`;

  return (
    <form
      className="grid max-w-3xl gap-4 sm:grid-cols-2"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <Field label={t.name} htmlFor="biz-name" error={errors.businessName}>
        <Input
          id="biz-name"
          maxLength={120}
          value={v.businessName}
          onChange={(e) => set("businessName", e.target.value)}
        />
      </Field>
      <Field label={t.email} htmlFor="biz-email" error={errors.businessEmail}>
        <Input
          id="biz-email"
          type="email"
          value={v.businessEmail}
          onChange={(e) => set("businessEmail", e.target.value)}
        />
      </Field>
      <Field label={t.website} htmlFor="biz-website" error={errors.businessWebsite}>
        <Input
          id="biz-website"
          value={v.businessWebsite}
          onChange={(e) => set("businessWebsite", e.target.value)}
        />
      </Field>
      <Field label={t.taxId} htmlFor="biz-tax" error={errors.taxId}>
        <Input
          id="biz-tax"
          maxLength={60}
          value={v.taxId}
          onChange={(e) => set("taxId", e.target.value)}
        />
      </Field>
      <Field label={t.address} htmlFor="biz-address" className="sm:col-span-2">
        <Textarea
          id="biz-address"
          rows={3}
          maxLength={500}
          value={v.businessAddress}
          onChange={(e) => set("businessAddress", e.target.value)}
        />
      </Field>
      <Field
        label={t.logoUrl}
        htmlFor="biz-logo"
        error={errors.logoUrl}
        hint={t.logoHint}
        className="sm:col-span-2"
      >
        <Input id="biz-logo" value={v.logoUrl} onChange={(e) => set("logoUrl", e.target.value)} />
      </Field>
      <Field
        label={t.prefix}
        htmlFor="biz-prefix"
        error={errors.invoicePrefix}
        hint={fill(t.prefixHint, { example })}
      >
        <Input
          id="biz-prefix"
          maxLength={10}
          value={v.invoicePrefix}
          onChange={(e) => set("invoicePrefix", e.target.value.toUpperCase())}
        />
      </Field>
      <Field label={t.dueDays} htmlFor="biz-due" error={errors.invoiceDueDays} hint={t.dueDaysHint}>
        <Input
          id="biz-due"
          type="number"
          min={0}
          max={120}
          value={v.invoiceDueDays}
          onChange={(e) => set("invoiceDueDays", Number(e.target.value))}
        />
      </Field>
      <Field
        label={t.workHours}
        htmlFor="biz-hours"
        error={errors.workHoursPerDay}
        hint={t.workHoursHint}
      >
        <Input
          id="biz-hours"
          type="number"
          min={0.5}
          max={16}
          step={0.5}
          value={v.workHoursPerDay}
          onChange={(e) => set("workHoursPerDay", Number(e.target.value))}
        />
      </Field>
      <Field label={t.defaultProfile} htmlFor="biz-profile" className="sm:col-span-2">
        <Select
          id="biz-profile"
          value={v.defaultPaymentProfileId}
          onChange={(e) => set("defaultPaymentProfileId", e.target.value)}
        >
          <option value="">{messages.common.none}</option>
          {profiles
            .filter((p) => p.active || p.id === v.defaultPaymentProfileId)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
        </Select>
      </Field>
      <Field label={t.footer} htmlFor="biz-footer" hint={t.footerHint} className="sm:col-span-2">
        <Input
          id="biz-footer"
          maxLength={500}
          value={v.invoiceFooter}
          onChange={(e) => set("invoiceFooter", e.target.value)}
        />
      </Field>
      <div className="sm:col-span-2">
        <Button type="submit" disabled={pending}>
          {pending ? messages.common.saving : messages.common.save}
        </Button>
      </div>
    </form>
  );
}
