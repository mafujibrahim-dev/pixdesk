"use client";

import { Send } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge, Field, Select } from "@/components/ui/misc";
import { fill, messages } from "@/lib/i18n";
import { ALERT_KINDS, BOT_COMMANDS, type AlertKind } from "@/lib/telegram";
import { formatDate } from "@/lib/format";
import {
  digestNowAction,
  offsiteNowAction,
  saveTelegramSettingsAction,
  startLinkingAction,
  telegramTestAction,
  unlinkTelegramAction,
} from "@/server/actions/telegram";

const t = messages.telegram;
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const TIMES = Array.from({ length: 13 }, (_, i) => {
  const minutes = 6 * 60 + i * 30;
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
});

type Status = {
  mode: "polling" | "webhook" | "off";
  bot: string | null;
  linked: boolean;
  digestTime: string;
  digestDays: number[];
  digestWhenOverdue: boolean;
  alerts: string[];
  quiet: boolean;
  offsiteSentOn: string | null;
};

export function TelegramSettings({ status }: { status: Status }) {
  const [pending, start] = useTransition();
  const [link, setLink] = useState<{
    code: string;
    bot: string | null;
    link: string | null;
  } | null>(null);
  const [v, setV] = useState({
    digestTime: status.digestTime,
    digestDays: status.digestDays,
    digestWhenOverdue: status.digestWhenOverdue,
    alerts: status.alerts as AlertKind[],
    quiet: status.quiet,
  });

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, done: string) =>
    start(async () => {
      const res = await fn();
      if (!res.ok) return void toast.error(res.error);
      toast.success(done);
    });

  if (status.mode === "off") {
    return (
      <section className="space-y-2 rounded-xl border p-4">
        <h2 className="font-semibold">{t.setupTitle}</h2>
        <p className="text-muted-foreground text-sm whitespace-pre-line">{t.setupSteps}</p>
      </section>
    );
  }

  const toggle = <T,>(list: T[], x: T) =>
    list.includes(x) ? list.filter((y) => y !== x) : [...list, x];

  return (
    <div className="space-y-8">
      <section className="space-y-3 rounded-xl border p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Send className="text-muted-foreground size-4" aria-hidden />
          <h2 className="mr-auto font-semibold">{t.linkTitle}</h2>
          {status.bot ? <Badge tone="slate">@{status.bot}</Badge> : null}
          <Badge tone={status.linked ? "green" : "amber"}>
            {status.linked ? t.linkedTo : t.notLinkedYet}
          </Badge>
        </div>
        <p className="text-muted-foreground text-xs">{t.mode[status.mode]}</p>
        {status.linked ? (
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() => run(telegramTestAction, t.tested)}
            >
              {t.test}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() => run(digestNowAction, t.digestSent)}
            >
              {t.digestNow}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="text-destructive"
              disabled={pending}
              onClick={() => run(unlinkTelegramAction, t.unlinked)}
            >
              {t.unlink}
            </Button>
          </div>
        ) : (
          <div className="space-y-2">
            <Button
              size="sm"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const res = await startLinkingAction();
                  if (!res.ok) return void toast.error(res.error);
                  setLink(res.data);
                })
              }
            >
              {t.linkButton}
            </Button>
            {link ? (
              <div className="bg-muted space-y-1 rounded-lg p-3 text-sm">
                <p>{fill(t.linkHint, { bot: link.bot ?? "" })}</p>
                {link.link ? (
                  <a
                    className="text-primary font-medium break-all underline"
                    href={link.link}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {link.link}
                  </a>
                ) : null}
                <p className="font-mono text-xs">{fill(t.linkCommand, { code: link.code })}</p>
              </div>
            ) : null}
          </div>
        )}
      </section>

      {status.linked ? (
        <section className="space-y-2">
          <h2 className="font-semibold">{t.offsiteTitle}</h2>
          <p className="text-muted-foreground text-sm">
            {t.offsiteBody}{" "}
            {status.offsiteSentOn
              ? fill(t.offsiteLast, {
                  date: formatDate(new Date(`${status.offsiteSentOn}T12:00:00Z`)),
                })
              : t.offsiteNever}
          </p>
          <Button
            size="sm"
            variant="outline"
            disabled={pending}
            onClick={() => run(offsiteNowAction, t.offsiteSent)}
          >
            {t.offsiteNow}
          </Button>
        </section>
      ) : null}

      <form
        className="space-y-6"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => saveTelegramSettingsAction(v), t.saved);
        }}
      >
        <section className="space-y-3">
          <h2 className="font-semibold">{t.digestTitle}</h2>
          <div className="flex flex-wrap items-end gap-4">
            <Field label={t.digestTime} htmlFor="digest-time">
              <Select
                id="digest-time"
                value={v.digestTime}
                onChange={(e) => setV({ ...v, digestTime: e.target.value })}
              >
                {(TIMES.includes(v.digestTime) ? TIMES : [v.digestTime, ...TIMES]).map((x) => (
                  <option key={x} value={x}>
                    {x}
                  </option>
                ))}
              </Select>
            </Field>
            <fieldset className="grid gap-1.5">
              <legend className="mb-1.5 text-sm font-medium">{t.digestDays}</legend>
              <div className="flex flex-wrap gap-1">
                {DAY_NAMES.map((name, day) => (
                  <label
                    key={name}
                    className="has-[:checked]:bg-primary has-[:checked]:text-primary-foreground cursor-pointer rounded-md border px-2 py-1 text-xs"
                  >
                    <input
                      type="checkbox"
                      className="sr-only"
                      checked={v.digestDays.includes(day)}
                      onChange={() => setV({ ...v, digestDays: toggle(v.digestDays, day).sort() })}
                    />
                    {name}
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={v.digestWhenOverdue}
              onChange={(e) => setV({ ...v, digestWhenOverdue: e.target.checked })}
            />
            {t.digestWhenOverdue}
          </label>
        </section>

        <section className="space-y-2">
          <h2 className="font-semibold">{t.alertsTitle}</h2>
          {ALERT_KINDS.map((k) => (
            <label key={k} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={v.alerts.includes(k)}
                onChange={() => setV({ ...v, alerts: toggle(v.alerts, k) })}
              />
              {t.alertKinds[k]}
            </label>
          ))}
          <label className="flex items-center gap-2 pt-2 text-sm">
            <input
              type="checkbox"
              checked={v.quiet}
              onChange={(e) => setV({ ...v, quiet: e.target.checked })}
            />
            {t.quiet}
          </label>
        </section>

        <Button type="submit" size="sm" disabled={pending}>
          {t.save}
        </Button>
      </form>

      <section className="space-y-2">
        <h2 className="font-semibold">{t.commandsTitle}</h2>
        <ul className="text-muted-foreground space-y-1 text-sm">
          {BOT_COMMANDS.map((c) => (
            <li key={c.command}>
              <code className="text-foreground">/{c.command}</code> · {c.description}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
