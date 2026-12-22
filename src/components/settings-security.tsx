"use client";

import { Laptop, Plus, Smartphone } from "lucide-react";
import { useState, useTransition, type FormEvent } from "react";
import { toast } from "sonner";
import { Ago } from "@/components/ago";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Badge, Field } from "@/components/ui/misc";
import { formatDate } from "@/lib/format";
import { fill, messages } from "@/lib/i18n";
import {
  changePasswordAction,
  confirmAddFactorAction,
  removeFactorAction,
  renameFactorAction,
  signOutOthersAction,
  startAddFactorAction,
} from "@/server/actions/security";
import type { SecurityDevice, SecurityFactor } from "@/server/security";

const t = messages.security;

export function SecuritySettings({
  passwordChangedAt,
  factors,
  devices,
}: {
  passwordChangedAt: Date | null;
  factors: SecurityFactor[];
  devices: SecurityDevice[];
}) {
  return (
    <div className="space-y-10">
      <PasswordSection changedAt={passwordChangedAt} />
      <FactorsSection factors={factors} />
      <DevicesSection devices={devices} />
    </div>
  );
}

function PasswordSection({ changedAt }: { changedAt: Date | null }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    setError(null);
    start(async () => {
      const res = await changePasswordAction({
        current: String(data.get("current") ?? ""),
        next: String(data.get("next") ?? ""),
        repeat: String(data.get("repeat") ?? ""),
      });
      if (!res.ok) return void setError(res.error);
      form.reset();
      toast.success(t.changed);
    });
  };

  return (
    <section className="space-y-3">
      <h2 className="font-semibold">{t.passwordTitle}</h2>
      <p className="text-muted-foreground text-sm">
        {t.passwordBody}
        {changedAt ? ` ${fill(t.passwordChangedOn, { date: formatDate(changedAt) })}` : ""}
      </p>
      <form onSubmit={submit} className="grid max-w-md gap-3">
        <Field label={t.current} htmlFor="pw-current">
          <Input
            id="pw-current"
            name="current"
            type="password"
            autoComplete="current-password"
            required
          />
        </Field>
        <Field label={t.next} htmlFor="pw-next">
          <Input id="pw-next" name="next" type="password" autoComplete="new-password" required />
        </Field>
        <Field label={t.repeat} htmlFor="pw-repeat">
          <Input
            id="pw-repeat"
            name="repeat"
            type="password"
            autoComplete="new-password"
            required
          />
        </Field>
        {error ? (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        ) : null}
        <div>
          <Button type="submit" disabled={pending}>
            {pending ? t.changing : t.change}
          </Button>
        </div>
      </form>
    </section>
  );
}

type Adding = { id: string; name: string; secret: string; qr: string };

function FactorsSection({ factors }: { factors: SecurityFactor[] }) {
  const confirm = useConfirm();
  const [pending, start] = useTransition();
  const [adding, setAdding] = useState<Adding | null>(null);
  const [renaming, setRenaming] = useState<SecurityFactor | null>(null);

  const add = () =>
    start(async () => {
      const res = await startAddFactorAction();
      if (!res.ok) return void toast.error(res.error);
      setAdding(res.data);
    });

  const remove = async (f: SecurityFactor) => {
    const ok = await confirm({
      title: fill(t.removeTitle, { name: f.name }),
      body: t.removeBody,
      confirmLabel: t.remove,
      destructive: true,
    });
    if (!ok) return;
    start(async () => {
      const res = await removeFactorAction(f.id);
      if (!res.ok) return void toast.error(res.error);
      toast.success(t.removed);
    });
  };

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="mr-auto font-semibold">{t.factorsTitle}</h2>
        <Button size="sm" onClick={add} disabled={pending}>
          <Plus /> {t.addFactor}
        </Button>
      </div>
      <p className="text-muted-foreground text-sm">{t.factorsBody}</p>
      <ul className="divide-y rounded-xl border">
        {factors.map((f) => (
          <li
            key={f.id}
            className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-3 text-sm"
          >
            <Smartphone className="text-muted-foreground size-4 shrink-0" aria-hidden />
            <span className="font-medium">{f.name}</span>
            <span className="text-muted-foreground basis-full text-xs sm:basis-auto">
              {fill(t.addedOn, { date: formatDate(f.createdAt) })} ·{" "}
              {f.lastUsedAt ? <Ago date={f.lastUsedAt} template={t.lastUsed} /> : t.neverUsed}
            </span>
            <span className="ml-auto flex gap-1">
              <Button size="sm" variant="ghost" onClick={() => setRenaming(f)} disabled={pending}>
                {t.rename}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="text-destructive"
                onClick={() => remove(f)}
                disabled={pending || factors.length <= 1}
                title={factors.length <= 1 ? t.lastFactor : undefined}
              >
                {t.remove}
              </Button>
            </span>
          </li>
        ))}
      </ul>
      {adding ? <AddFactorDialog adding={adding} onClose={() => setAdding(null)} /> : null}
      {renaming ? <RenameDialog factor={renaming} onClose={() => setRenaming(null)} /> : null}
    </section>
  );
}

function AddFactorDialog({ adding, onClose }: { adding: Adding; onClose: () => void }) {
  const [name, setName] = useState(adding.name);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    start(async () => {
      const res = await confirmAddFactorAction({ id: adding.id, name, code });
      if (!res.ok) {
        setCode("");
        return void setError(res.error);
      }
      toast.success(t.added);
      onClose();
    });
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t.addTitle}</DialogTitle>
          <DialogDescription>{t.addBody}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="flex justify-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={adding.qr}
              alt={messages.auth.qrAlt}
              className="size-44 rounded-md bg-white p-2"
            />
          </div>
          <p className="text-muted-foreground text-xs break-all">
            {messages.auth.setupSecret} <code className="text-foreground">{adding.secret}</code>
          </p>
          <Field label={t.name} htmlFor="factor-name">
            <Input
              id="factor-name"
              value={name}
              maxLength={60}
              required
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Field label={messages.auth.code} htmlFor="factor-code">
            <Input
              id="factor-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              required
              className="text-center font-mono text-lg tracking-[0.5em]"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            />
          </Field>
          {error ? (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t.cancel}
            </Button>
            <Button type="submit" disabled={pending || code.length !== 6 || !name.trim()}>
              {t.add}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RenameDialog({ factor, onClose }: { factor: SecurityFactor; onClose: () => void }) {
  const [name, setName] = useState(factor.name);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    start(async () => {
      const res = await renameFactorAction({ id: factor.id, name });
      if (!res.ok) return void setError(res.error);
      toast.success(t.renamed);
      onClose();
    });
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t.renameTitle}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <Field label={t.name} htmlFor="rename-factor">
            <Input
              id="rename-factor"
              value={name}
              maxLength={60}
              required
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          {error ? (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t.cancel}
            </Button>
            <Button type="submit" disabled={pending || !name.trim()}>
              {t.save}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DevicesSection({ devices }: { devices: SecurityDevice[] }) {
  const confirm = useConfirm();
  const [pending, start] = useTransition();
  const others = devices.filter((d) => !d.current).length;

  const signOut = async () => {
    const ok = await confirm({
      title: t.signOutOthersTitle,
      body: t.signOutOthersBody,
      confirmLabel: t.signOutOthers,
      destructive: true,
    });
    if (!ok) return;
    start(async () => {
      const res = await signOutOthersAction();
      if (!res.ok) return void toast.error(res.error);
      toast.success(t.signedOutOthers);
    });
  };

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="mr-auto font-semibold">{t.devicesTitle}</h2>
        <Button size="sm" variant="outline" onClick={signOut} disabled={pending || others === 0}>
          {t.signOutOthers}
        </Button>
      </div>
      <p className="text-muted-foreground text-sm">{t.devicesBody}</p>
      <ul className="divide-y rounded-xl border">
        {devices.map((d) => (
          <li
            key={d.id}
            className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-3 text-sm"
          >
            <Laptop className="text-muted-foreground size-4 shrink-0" aria-hidden />
            <span className="font-medium">{d.device}</span>
            {d.current ? <Badge tone="green">{t.thisDevice}</Badge> : null}
            <span className="text-muted-foreground basis-full text-xs sm:basis-auto">
              {fill(t.signedIn, { date: formatDate(d.signedInAt) })} ·{" "}
              <Ago date={d.lastSeenAt} template={t.active} />
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
