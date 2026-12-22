"use client";

import { DatabaseBackup, Download, FileJson, FileSpreadsheet, Upload } from "lucide-react";
import Link from "next/link";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/format";
import { fill, messages } from "@/lib/i18n";
import { backupNowAction } from "@/server/actions/backup";
import type { BackupItem } from "@/server/backup";

const t = messages.data;

const size = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1048576).toFixed(1)} MB`;

export function DataSettings({
  backups,
  available,
}: {
  backups: BackupItem[];
  available: boolean;
}) {
  const [pending, start] = useTransition();
  const backupNow = () =>
    start(async () => {
      const res = await backupNowAction();
      if (!res.ok) return void toast.error(res.error);
      toast.success(t.backedUp);
    });

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <h2 className="font-semibold">{t.exportTitle}</h2>
        <div className="grid gap-3 md:grid-cols-2">
          {[
            { href: "/settings/data/csv", icon: FileSpreadsheet, label: t.csv, body: t.csvBody },
            { href: "/settings/data/json", icon: FileJson, label: t.json, body: t.jsonBody },
          ].map((x) => (
            <div key={x.href} className="bg-card space-y-3 rounded-xl border p-4">
              <p className="text-muted-foreground text-sm">{x.body}</p>
              <Button asChild variant="outline" size="sm">
                {/* A plain link: the browser downloads the file. */}
                <a href={x.href} download>
                  <x.icon /> {x.label}
                </a>
              </Button>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold">{messages.importer.title}</h2>
        <div className="bg-card flex flex-wrap items-center gap-3 rounded-xl border p-4">
          <p className="text-muted-foreground mr-auto max-w-xl text-sm">{messages.importer.body}</p>
          <Button asChild variant="outline" size="sm">
            <Link href="/settings/data/import">
              <Upload /> {messages.importer.open}
            </Link>
          </Button>
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="mr-auto font-semibold">{t.backupsTitle}</h2>
          <Button size="sm" onClick={backupNow} disabled={pending || !available}>
            <DatabaseBackup /> {t.backupNow}
          </Button>
        </div>
        <p className="text-muted-foreground text-sm">{t.backupsBody}</p>
        {!available ? (
          <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
            {t.unavailable}
          </p>
        ) : backups.length ? (
          <ul className="divide-y rounded-xl border">
            {backups.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
                <span className="font-medium tabular-nums">{formatDateTime(b.createdAt)}</span>
                <span className="text-muted-foreground">
                  {t.kinds[b.kind as keyof typeof t.kinds] ?? b.kind} ·{" "}
                  {fill(t.rows, { n: b.rows })} · {size(b.sizeBytes)}
                </span>
                {b.present ? (
                  <Button asChild size="sm" variant="ghost" className="ml-auto h-7">
                    <a href={`/settings/data/backups/${b.id}`} download>
                      <Download /> {t.download}
                    </a>
                  </Button>
                ) : (
                  <span className="text-muted-foreground ml-auto text-xs">{t.missing}</span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <div className="text-muted-foreground rounded-xl border border-dashed p-6 text-center text-sm">
            <p>{t.noBackups}</p>
            <Button
              className="mt-3"
              size="sm"
              variant="outline"
              onClick={backupNow}
              disabled={pending}
            >
              <DatabaseBackup /> {t.backupNow}
            </Button>
          </div>
        )}
      </section>

      <section className="space-y-1">
        <h2 className="font-semibold">{t.restoreTitle}</h2>
        <p className="text-muted-foreground text-sm">{t.restoreBody}</p>
      </section>
    </div>
  );
}
