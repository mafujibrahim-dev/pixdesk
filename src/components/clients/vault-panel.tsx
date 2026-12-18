"use client";

import { Check, Copy, Eye, EyeOff, KeyRound, Lock, Pencil, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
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
import { Badge, Field, Select, Textarea } from "@/components/ui/misc";
import { useDelete } from "@/components/use-delete";
import { formatDate } from "@/lib/format";
import { fill, messages } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { VAULT_PLATFORMS, type VaultPlatform } from "@/lib/validation/vault";
import { lockVaultAction, revealVaultAction, saveVaultAction } from "@/server/actions/vault";
import type { VaultRow } from "@/server/vault";

const t = messages.vault;
const f = t.fields;
const HIDE_AFTER_S = 30;

type Field = "secret" | "notes";
type Shown = { key: string; value: string; left: number };

export function VaultPanel({
  clientId,
  entries,
  ready,
  unlockedUntil,
}: {
  clientId: string;
  entries: VaultRow[];
  ready: boolean;
  unlockedUntil: number | null;
}) {
  const remove = useDelete();
  const [currentOnly, setCurrentOnly] = useState(false);
  const [editing, setEditing] = useState<{ entry?: VaultRow } | null>(null);
  const [until, setUntil] = useState(unlockedUntil);
  const [shown, setShown] = useState<Shown[]>([]);
  const [asking, setAsking] = useState<{ id: string; field: Field } | null>(null);
  const [pending, start] = useTransition();

  // Count revealed values down and drop them after 30 s; drop the unlock when it expires.
  const hasShown = shown.length > 0;
  useEffect(() => {
    if (!hasShown && !until) return;
    const timer = setInterval(() => {
      setShown((all) => all.map((x) => ({ ...x, left: x.left - 1 })).filter((x) => x.left > 0));
      setUntil((u) => (u && u > Date.now() ? u : null));
    }, 1000);
    return () => clearInterval(timer);
  }, [hasShown, until]);

  const keyOf = (id: string, field: Field) => `${id}:${field}`;
  const valueOf = (id: string, field: Field) => shown.find((x) => x.key === keyOf(id, field));
  const hide = (id: string, field: Field) =>
    setShown((all) => all.filter((x) => x.key !== keyOf(id, field)));

  const doReveal = (id: string, field: Field, code?: string) =>
    start(async () => {
      const res = await revealVaultAction({ id, field, code });
      if (!res.ok) return void toast.error(res.error);
      if ("needsCode" in res.data) return setAsking({ id, field });
      const { value, until: u } = res.data;
      setAsking(null);
      setUntil(u);
      setShown((all) => [
        ...all.filter((x) => x.key !== keyOf(id, field)),
        { key: keyOf(id, field), value, left: HIDE_AFTER_S },
      ]);
    });

  const lock = () =>
    start(async () => {
      await lockVaultAction();
      setUntil(null);
      setShown([]);
      toast.success(t.locked);
    });

  const list = currentOnly ? entries.filter((e) => !e.revokedOn) : entries;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start gap-3">
        <p className="text-muted-foreground mr-auto max-w-xl text-sm">{t.body}</p>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4"
            checked={currentOnly}
            onChange={(e) => setCurrentOnly(e.target.checked)}
          />
          {t.currentOnly}
        </label>
        <Button size="sm" onClick={() => setEditing({})} disabled={!ready}>
          <Plus /> {t.add}
        </Button>
      </div>

      {!ready ? (
        <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
          {t.noKey}
        </p>
      ) : null}

      {until ? (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm">
          <KeyRound className="size-4 text-emerald-700 dark:text-emerald-300" aria-hidden />
          <span className="mr-auto">
            {fill(t.unlocked, {
              time: new Intl.DateTimeFormat("en-GB", {
                hour: "2-digit",
                minute: "2-digit",
                timeZone: "Asia/Dhaka",
              }).format(until),
            })}
          </span>
          <Button size="sm" variant="ghost" onClick={lock} disabled={pending}>
            <Lock /> {t.lock}
          </Button>
        </div>
      ) : null}

      {list.length ? (
        <ul className="space-y-3">
          {list.map((e) => (
            <li
              key={e.id}
              className={cn("bg-card space-y-2 rounded-xl border p-4", e.revokedOn && "opacity-60")}
            >
              <div className="flex flex-wrap items-start gap-2">
                <div className="mr-auto min-w-0">
                  <p className="font-medium">
                    {t.platforms[e.platform]}
                    {e.accessLevel ? (
                      <Badge className="ml-2 align-middle">{e.accessLevel}</Badge>
                    ) : null}
                  </p>
                  {e.accountRef ? (
                    <p className="text-muted-foreground font-mono text-sm break-all">
                      {e.accountRef}
                    </p>
                  ) : null}
                  <p className="text-muted-foreground text-xs">
                    {[
                      e.grantedOn ? fill(t.granted, { date: formatDate(e.grantedOn) }) : null,
                      e.revokedOn ? fill(t.revoked, { date: formatDate(e.revokedOn) }) : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-8"
                  aria-label={`${t.editTitle}: ${t.platforms[e.platform]}`}
                  onClick={() => setEditing({ entry: e })}
                  disabled={!ready}
                >
                  <Pencil className="size-4" />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-8"
                  aria-label={`${messages.common.delete}: ${t.platforms[e.platform]}`}
                  onClick={() =>
                    remove({ type: "vault", id: e.id, label: t.platforms[e.platform] })
                  }
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
              {e.hasSecret ? (
                <SecretLine
                  label={e.secretLabel ?? f.secret}
                  shown={valueOf(e.id, "secret")}
                  onReveal={() => doReveal(e.id, "secret")}
                  onHide={() => hide(e.id, "secret")}
                  disabled={pending || !ready}
                  revealText={t.reveal}
                />
              ) : null}
              {e.hasNotes ? (
                <SecretLine
                  label={f.notes}
                  shown={valueOf(e.id, "notes")}
                  onReveal={() => doReveal(e.id, "notes")}
                  onHide={() => hide(e.id, "notes")}
                  disabled={pending || !ready}
                  revealText={t.revealNotes}
                  multiline
                />
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <div className="text-muted-foreground rounded-xl border border-dashed p-8 text-center text-sm">
          <p>{t.empty}</p>
          <Button
            className="mt-3"
            size="sm"
            variant="outline"
            onClick={() => setEditing({})}
            disabled={!ready}
          >
            <Plus /> {t.add}
          </Button>
        </div>
      )}

      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-h-[92vh] max-w-xl overflow-y-auto">
          {editing ? (
            <VaultForm clientId={clientId} entry={editing.entry} onDone={() => setEditing(null)} />
          ) : null}
        </DialogContent>
      </Dialog>

      <UnlockDialog
        open={asking !== null}
        pending={pending}
        onCancel={() => setAsking(null)}
        onCode={(code) => asking && doReveal(asking.id, asking.field, code)}
      />
    </div>
  );
}

function SecretLine({
  label,
  shown,
  onReveal,
  onHide,
  disabled,
  revealText,
  multiline,
}: {
  label: string;
  shown?: Shown;
  onReveal: () => void;
  onHide: () => void;
  disabled: boolean;
  revealText: string;
  multiline?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(copiedTimer.current), []);
  const copy = async () => {
    if (!shown) return;
    await navigator.clipboard.writeText(shown.value);
    setCopied(true);
    clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => setCopied(false), 1500);
  };
  return (
    <div className="bg-muted/40 flex flex-wrap items-start gap-2 rounded-lg px-3 py-2 text-sm">
      <span className="text-muted-foreground w-28 shrink-0">{label}</span>
      {shown ? (
        <>
          <span
            className={cn(
              "min-w-0 flex-1 font-mono break-all",
              multiline && "font-sans whitespace-pre-wrap",
            )}
          >
            {shown.value}
          </span>
          <span className="text-muted-foreground text-xs tabular-nums" aria-live="polite">
            {fill(t.hidesIn, { s: shown.left })}
          </span>
          <Button size="sm" variant="ghost" className="h-7" onClick={copy}>
            {copied ? <Check /> : <Copy />} {copied ? t.copied : t.copy}
          </Button>
          <Button size="sm" variant="ghost" className="h-7" onClick={onHide}>
            <EyeOff /> {t.hide}
          </Button>
        </>
      ) : (
        <>
          <span className="text-muted-foreground flex-1 font-mono" aria-hidden>
            ••••••••
          </span>
          <Button
            size="sm"
            variant="outline"
            className="h-7"
            onClick={onReveal}
            disabled={disabled}
          >
            <Eye /> {revealText}
          </Button>
        </>
      )}
    </div>
  );
}

function UnlockDialog({
  open,
  pending,
  onCancel,
  onCode,
}: {
  open: boolean;
  pending: boolean;
  onCancel: () => void;
  onCode: (code: string) => void;
}) {
  const [code, setCode] = useState("");
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) onCancel();
        setCode("");
      }}
    >
      <DialogContent className="max-w-sm">
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (/^\d{6}$/.test(code)) onCode(code);
            setCode("");
          }}
        >
          <DialogHeader>
            <DialogTitle>{t.unlockTitle}</DialogTitle>
            <DialogDescription>{t.unlockBody}</DialogDescription>
          </DialogHeader>
          <Field label={t.code} htmlFor="vault-code">
            <Input
              id="vault-code"
              autoFocus
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="\d{6}"
              maxLength={6}
              className="font-mono text-lg tracking-[0.3em]"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onCancel}>
              {messages.common.cancel}
            </Button>
            <Button type="submit" disabled={pending || code.length !== 6}>
              {t.unlock}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function VaultForm({
  clientId,
  entry: e,
  onDone,
}: {
  clientId: string;
  entry?: VaultRow;
  onDone: () => void;
}) {
  const [v, setV] = useState({
    platform: e?.platform ?? ("gtm" as VaultPlatform),
    accountRef: e?.accountRef ?? "",
    accessLevel: e?.accessLevel ?? "",
    grantedOn: e?.grantedOn ?? "",
    revokedOn: e?.revokedOn ?? "",
    secretLabel: e?.secretLabel ?? "",
    secret: "",
    clearSecret: false,
    notes: "",
    clearNotes: false,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const set = <K extends keyof typeof v>(k: K, value: (typeof v)[K]) =>
    setV((prev) => ({ ...prev, [k]: value }));

  const submit = () =>
    start(async () => {
      const res = await saveVaultAction({ id: e?.id, clientId, ...v });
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
      autoComplete="off"
      onSubmit={(ev) => {
        ev.preventDefault();
        submit();
      }}
    >
      <DialogHeader>
        <DialogTitle>{e ? t.editTitle : t.newTitle}</DialogTitle>
        <DialogDescription className="sr-only">{t.body}</DialogDescription>
      </DialogHeader>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={f.platform} htmlFor="vault-platform">
          <Select
            id="vault-platform"
            value={v.platform}
            onChange={(ev) => set("platform", ev.target.value as VaultPlatform)}
          >
            {VAULT_PLATFORMS.map((p) => (
              <option key={p} value={p}>
                {t.platforms[p]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={f.accessLevel} htmlFor="vault-level" error={errors.accessLevel}>
          <Input
            id="vault-level"
            maxLength={80}
            placeholder={f.accessLevelPlaceholder}
            value={v.accessLevel}
            onChange={(ev) => set("accessLevel", ev.target.value)}
          />
        </Field>
        <Field
          label={f.accountRef}
          htmlFor="vault-ref"
          error={errors.accountRef}
          className="sm:col-span-2"
        >
          <Input
            id="vault-ref"
            maxLength={200}
            className="font-mono"
            value={v.accountRef}
            onChange={(ev) => set("accountRef", ev.target.value)}
          />
        </Field>
        <Field label={f.grantedOn} htmlFor="vault-granted" error={errors.grantedOn}>
          <Input
            id="vault-granted"
            type="date"
            value={v.grantedOn}
            onChange={(ev) => set("grantedOn", ev.target.value)}
          />
        </Field>
        <Field label={f.revokedOn} htmlFor="vault-revoked" error={errors.revokedOn}>
          <Input
            id="vault-revoked"
            type="date"
            value={v.revokedOn}
            onChange={(ev) => set("revokedOn", ev.target.value)}
          />
        </Field>
        <Field label={f.secretLabel} htmlFor="vault-label" error={errors.secretLabel}>
          <Input
            id="vault-label"
            maxLength={60}
            placeholder={f.secretLabelPlaceholder}
            value={v.secretLabel}
            onChange={(ev) => set("secretLabel", ev.target.value)}
          />
        </Field>
        <Field
          label={f.secret}
          htmlFor="vault-secret"
          error={errors.secret}
          hint={e?.hasSecret ? f.secretKeep : f.secretHint}
        >
          <Input
            id="vault-secret"
            type="password"
            autoComplete="new-password"
            maxLength={4000}
            value={v.secret}
            disabled={v.clearSecret}
            onChange={(ev) => set("secret", ev.target.value)}
          />
        </Field>
        {e?.hasSecret ? (
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input
              type="checkbox"
              className="size-4"
              checked={v.clearSecret}
              onChange={(ev) => setV((p) => ({ ...p, clearSecret: ev.target.checked, secret: "" }))}
            />
            {f.removeSecret}
          </label>
        ) : null}
        <Field
          label={f.notes}
          htmlFor="vault-notes"
          error={errors.notes}
          hint={e?.hasNotes ? f.notesKeep : f.notesHint}
          className="sm:col-span-2"
        >
          <Textarea
            id="vault-notes"
            rows={3}
            maxLength={4000}
            value={v.notes}
            disabled={v.clearNotes}
            onChange={(ev) => set("notes", ev.target.value)}
          />
        </Field>
        {e?.hasNotes ? (
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input
              type="checkbox"
              className="size-4"
              checked={v.clearNotes}
              onChange={(ev) => setV((p) => ({ ...p, clearNotes: ev.target.checked, notes: "" }))}
            />
            {f.removeNotes}
          </label>
        ) : null}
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
