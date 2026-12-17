"use client";

import { Eye, EyeOff, Pencil, Plus } from "lucide-react";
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
import { Badge, Field, Textarea } from "@/components/ui/misc";
import { formatPercentBp } from "@/lib/fx";
import { messages } from "@/lib/i18n";
import { minorToInput } from "@/lib/money";
import {
  saveFeeProfileAction,
  savePaymentProfileAction,
  setFeeActiveAction,
  setPaymentProfileActiveAction,
} from "@/server/actions/money";
import type { FeeProfile, PaymentProfile } from "@/server/money-settings";

const t = messages.money.fees;
const pt = messages.money.paymentProfiles;

type Kind = FeeProfile["kind"];
type FeeDraft = { id?: string; name: string; kind: Kind; percent: string; fixed: string };

export function FeeSettings({ fees }: { fees: FeeProfile[] }) {
  const [draft, setDraft] = useState<FeeDraft | null>(null);
  const [, start] = useTransition();

  const toggle = (f: FeeProfile) =>
    start(async () => {
      const res = await setFeeActiveAction({ id: f.id, active: !f.active });
      if (!res.ok) toast.error(res.error);
    });

  const open = (kind: Kind, f?: FeeProfile) =>
    setDraft(
      f
        ? {
            id: f.id,
            name: f.name,
            kind: f.kind,
            percent: formatPercentBp(f.percentBp),
            fixed: BigInt(f.fixedMinor) ? minorToInput(BigInt(f.fixedMinor), "USD") : "",
          }
        : { name: "", kind, percent: "", fixed: "" },
    );

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">{t.title}</h2>
        <p className="text-muted-foreground text-sm">{t.intro}</p>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {(["platform", "withdrawal"] as const).map((kind) => (
          <div key={kind} className="rounded-xl border">
            <div className="flex items-start justify-between gap-3 border-b p-4">
              <div>
                <h3 className="font-medium">{kind === "platform" ? t.platform : t.withdrawal}</h3>
                <p className="text-muted-foreground text-xs">
                  {kind === "platform" ? t.platformHint : t.withdrawalHint}
                </p>
              </div>
              <Button size="sm" variant="outline" onClick={() => open(kind)}>
                <Plus aria-hidden /> {t.add}
              </Button>
            </div>
            <ul className="divide-y">
              {fees
                .filter((f) => f.kind === kind)
                .map((f) => (
                  <li key={f.id} className="flex items-center gap-3 px-4 py-2.5">
                    <span className={f.active ? "font-medium" : "text-muted-foreground"}>
                      {f.name}
                    </span>
                    {!f.active ? <Badge tone="slate">{t.hidden}</Badge> : null}
                    <span className="text-muted-foreground ml-auto text-sm tabular-nums">
                      {formatPercentBp(f.percentBp)}%
                      {BigInt(f.fixedMinor) > 0n
                        ? ` + ${minorToInput(BigInt(f.fixedMinor), "USD")}`
                        : ""}
                    </span>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`${t.edit}: ${f.name}`}
                      onClick={() => open(kind, f)}
                    >
                      <Pencil aria-hidden />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`${f.active ? t.hide : t.show}: ${f.name}`}
                      onClick={() => toggle(f)}
                    >
                      {f.active ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
                    </Button>
                  </li>
                ))}
            </ul>
          </div>
        ))}
      </div>
      <Dialog open={Boolean(draft)} onOpenChange={(o) => !o && setDraft(null)}>
        <DialogContent className="sm:max-w-md">
          {draft ? <FeeForm draft={draft} onDone={() => setDraft(null)} /> : null}
        </DialogContent>
      </Dialog>
    </section>
  );
}

function FeeForm({ draft, onDone }: { draft: FeeDraft; onDone: () => void }) {
  const [v, setV] = useState(draft);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const set = <K extends keyof FeeDraft>(k: K, value: FeeDraft[K]) =>
    setV((o) => ({ ...o, [k]: value }));

  const submit = () =>
    start(async () => {
      const res = await saveFeeProfileAction(v);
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
      className="grid gap-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <DialogHeader>
        <DialogTitle>{draft.id ? t.edit : t.add}</DialogTitle>
        <DialogDescription>
          {draft.kind === "platform" ? t.platformHint : t.withdrawalHint}
        </DialogDescription>
      </DialogHeader>
      <Field label={t.name} htmlFor="fee-name" error={errors.name}>
        <Input
          id="fee-name"
          autoFocus
          maxLength={60}
          value={v.name}
          onChange={(e) => set("name", e.target.value)}
        />
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label={`${t.percent} (%)`} htmlFor="fee-percent" error={errors.percent}>
          <Input
            id="fee-percent"
            inputMode="decimal"
            value={v.percent}
            onChange={(e) => set("percent", e.target.value)}
          />
        </Field>
        <Field label={t.fixed} htmlFor="fee-fixed" error={errors.fixed} hint={t.fixedHint}>
          <Input
            id="fee-fixed"
            inputMode="decimal"
            value={v.fixed}
            onChange={(e) => set("fixed", e.target.value)}
          />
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

type ProfileDraft = { id?: string; name: string; instructions: string };

export function PaymentProfileSettings({ profiles }: { profiles: PaymentProfile[] }) {
  const [draft, setDraft] = useState<ProfileDraft | null>(null);
  const [, start] = useTransition();

  const toggle = (p: PaymentProfile) =>
    start(async () => {
      const res = await setPaymentProfileActiveAction({ id: p.id, active: !p.active });
      if (!res.ok) toast.error(res.error);
    });

  return (
    <section className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{pt.title}</h2>
          <p className="text-muted-foreground text-sm">{pt.intro}</p>
        </div>
        <Button variant="outline" onClick={() => setDraft({ name: "", instructions: "" })}>
          <Plus aria-hidden /> {pt.add}
        </Button>
      </div>
      {profiles.length ? (
        <ul className="grid gap-3 md:grid-cols-2">
          {profiles.map((p) => (
            <li key={p.id} className="rounded-xl border p-4">
              <div className="flex items-center gap-2">
                <span className={p.active ? "font-medium" : "text-muted-foreground"}>{p.name}</span>
                {!p.active ? <Badge tone="slate">{pt.hidden}</Badge> : null}
                <Button
                  size="icon"
                  variant="ghost"
                  className="ml-auto"
                  aria-label={`${pt.edit}: ${p.name}`}
                  onClick={() => setDraft(p)}
                >
                  <Pencil aria-hidden />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`${p.active ? pt.hide : pt.show}: ${p.name}`}
                  onClick={() => toggle(p)}
                >
                  {p.active ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
                </Button>
              </div>
              <p className="text-muted-foreground mt-2 text-sm whitespace-pre-line">
                {p.instructions}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <div className="rounded-xl border border-dashed p-6 text-center">
          <p className="font-medium">{pt.empty}</p>
          <p className="text-muted-foreground mt-1 text-sm">{pt.emptyBody}</p>
          <Button className="mt-4" onClick={() => setDraft({ name: "", instructions: "" })}>
            <Plus aria-hidden /> {pt.add}
          </Button>
        </div>
      )}
      <Dialog open={Boolean(draft)} onOpenChange={(o) => !o && setDraft(null)}>
        <DialogContent className="sm:max-w-lg">
          {draft ? <ProfileForm draft={draft} onDone={() => setDraft(null)} /> : null}
        </DialogContent>
      </Dialog>
    </section>
  );
}

function ProfileForm({ draft, onDone }: { draft: ProfileDraft; onDone: () => void }) {
  const [v, setV] = useState(draft);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();

  const submit = () =>
    start(async () => {
      const res = await savePaymentProfileAction({
        id: v.id,
        name: v.name,
        instructions: v.instructions,
      });
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        toast.error(res.error);
        return;
      }
      toast.success(pt.saved);
      onDone();
    });

  return (
    <form
      className="grid gap-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <DialogHeader>
        <DialogTitle>{draft.id ? pt.edit : pt.add}</DialogTitle>
        <DialogDescription>{pt.intro}</DialogDescription>
      </DialogHeader>
      <Field label={pt.name} htmlFor="pp-name" error={errors.name}>
        <Input
          id="pp-name"
          autoFocus
          maxLength={60}
          placeholder={pt.namePlaceholder}
          value={v.name}
          onChange={(e) => setV({ ...v, name: e.target.value })}
        />
      </Field>
      <Field label={pt.instructions} htmlFor="pp-instructions" error={errors.instructions}>
        <Textarea
          id="pp-instructions"
          rows={5}
          maxLength={1500}
          placeholder={pt.instructionsPlaceholder}
          value={v.instructions}
          onChange={(e) => setV({ ...v, instructions: e.target.value })}
        />
      </Field>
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
