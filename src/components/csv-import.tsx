"use client";

import { AlertTriangle, CheckCircle2, FileUp, XCircle } from "lucide-react";
import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Badge, Field, Select } from "@/components/ui/misc";
import { parseCsv } from "@/lib/csv-parse";
import { formatDateTime } from "@/lib/format";
import { fill, messages } from "@/lib/i18n";
import {
  guessMapping,
  IMPORT_FIELDS,
  IMPORT_KINDS,
  IMPORT_MAX_ROWS,
  type ImportKind,
} from "@/lib/import";
import { previewImportAction, runImportAction, undoImportAction } from "@/server/actions/import";
import type { ImportBatchItem, RowCheck } from "@/server/import";

const t = messages.importer;
type Parsed = { fileName: string; header: string[]; rows: string[][] };

export function CsvImport({ imports }: { imports: ImportBatchItem[] }) {
  const [kind, setKind] = useState<ImportKind>("clients");
  const [file, setFile] = useState<Parsed | null>(null);
  const [mapping, setMapping] = useState<Record<string, number | null>>({});
  const [checks, setChecks] = useState<RowCheck[] | null>(null);
  const [includeDuplicates, setIncludeDuplicates] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [pending, start] = useTransition();
  const confirm = useConfirm();

  const reset = (k = kind, f = file) => {
    setChecks(null);
    setMapping(f ? guessMapping(f.header, k) : {});
  };

  const onFile = async (input: HTMLInputElement) => {
    const picked = input.files?.[0];
    if (!picked) return;
    try {
      const { header, rows } = parseCsv(await picked.text());
      if (!header.length || !rows.length) return void toast.error(t.noRows);
      if (rows.length > IMPORT_MAX_ROWS)
        return void toast.error(fill(t.tooMany, { max: IMPORT_MAX_ROWS }));
      const parsed = { fileName: picked.name, header, rows };
      setFile(parsed);
      reset(kind, parsed);
    } catch {
      toast.error(t.readFailed);
    }
  };

  /** Rows as field → text, using the chosen columns. */
  const mapped = useMemo(() => {
    if (!file) return [];
    return file.rows.map((r) =>
      Object.fromEntries(
        Object.entries(mapping)
          .filter(([, i]) => i !== null && i !== undefined)
          .map(([key, i]) => [key, r[i!] ?? ""]),
      ),
    );
  }, [file, mapping]);

  const fields = IMPORT_FIELDS[kind];
  const labels = t.fields[kind] as Record<string, string>;
  const missingRequired = fields.some((f) => f.required && (mapping[f.key] ?? null) === null);

  const counts = useMemo(() => {
    const c = { ok: 0, warn: 0, dup: 0, err: 0 };
    for (const x of checks ?? []) {
      if (x.status === "error") c.err++;
      else if (x.duplicate) c.dup++;
      else if (x.status === "warning") c.warn++;
      else c.ok++;
    }
    return c;
  }, [checks]);
  const toImport = counts.ok + counts.warn + (includeDuplicates ? counts.dup : 0);

  const check = () =>
    start(async () => {
      const res = await previewImportAction({ kind, rows: mapped });
      if (!res.ok) return void toast.error(res.error);
      setChecks(res.data);
    });

  const run = () =>
    start(async () => {
      const res = await runImportAction({
        kind,
        fileName: file?.fileName ?? "",
        rows: mapped,
        includeDuplicates,
      });
      if (!res.ok) return void toast.error(res.error);
      toast.success(fill(t.imported, { n: res.data.imported, kind: t.kinds[kind] }));
      setFile(null);
      setChecks(null);
    });

  const undo = async (b: ImportBatchItem) => {
    const ok = await confirm({
      title: fill(t.undoTitle, { file: b.fileName }),
      body: fill(t.undoBody, { n: b.imported }),
      confirmLabel: t.undo,
      destructive: true,
    });
    if (!ok) return;
    start(async () => {
      const res = await undoImportAction(b.id);
      if (!res.ok) return void toast.error(res.error);
      toast.success(fill(t.undone, { n: res.data.removed }));
    });
  };

  const shown = (checks ?? []).filter((c) => showAll || c.status !== "ok" || c.duplicate);

  return (
    <div className="space-y-8">
      <section className="grid gap-4 rounded-xl border p-4 sm:grid-cols-2">
        <Field label={t.kind} htmlFor="import-kind">
          <Select
            id="import-kind"
            value={kind}
            onChange={(e) => {
              const k = e.target.value as ImportKind;
              setKind(k);
              reset(k);
            }}
          >
            {IMPORT_KINDS.map((k) => (
              <option key={k} value={k}>
                {t.kindLabels[k]}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label={t.file}
          htmlFor="import-file"
          hint={fill(t.fileHint, { max: IMPORT_MAX_ROWS })}
        >
          <input
            id="import-file"
            type="file"
            accept=".csv,text/csv,text/plain"
            className="file:bg-muted text-sm file:mr-3 file:rounded-md file:border-0 file:px-3 file:py-1.5"
            onChange={(e) => void onFile(e.currentTarget)}
          />
        </Field>
      </section>

      {file ? (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <FileUp className="text-muted-foreground size-4" aria-hidden />
            <h2 className="mr-auto font-semibold">{t.mapTitle}</h2>
            <span className="text-muted-foreground text-sm">
              {file.fileName} · {file.rows.length}
            </span>
          </div>
          <p className="text-muted-foreground text-sm">{t.mapBody}</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {fields.map((f) => {
              const i = mapping[f.key] ?? null;
              const sample = i !== null ? file.rows.find((r) => r[i])?.[i] : undefined;
              return (
                <Field
                  key={f.key}
                  label={`${labels[f.key] ?? f.key}${f.required ? " *" : ""}`}
                  htmlFor={`map-${f.key}`}
                  hint={sample ? fill(t.sample, { value: sample.slice(0, 40) }) : undefined}
                >
                  <Select
                    id={`map-${f.key}`}
                    value={i === null ? "" : String(i)}
                    onChange={(e) => {
                      setChecks(null);
                      setMapping({
                        ...mapping,
                        [f.key]: e.target.value === "" ? null : Number(e.target.value),
                      });
                    }}
                  >
                    <option value="">{t.notInFile}</option>
                    {file.header.map((h, n) => (
                      <option key={n} value={n}>
                        {h || `#${n + 1}`}
                      </option>
                    ))}
                  </Select>
                </Field>
              );
            })}
          </div>
          <Button onClick={check} disabled={pending || missingRequired}>
            {pending && !checks ? t.checking : t.check}
          </Button>
        </section>
      ) : null}

      {checks ? (
        <section className="space-y-3">
          <p className="text-sm font-medium" data-testid="import-counts">
            {fill(t.results, {
              ok: counts.ok,
              warn: counts.warn,
              dup: counts.dup,
              err: counts.err,
            })}
          </p>
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={includeDuplicates}
                onChange={(e) => setIncludeDuplicates(e.target.checked)}
              />
              {t.includeDuplicates}
            </label>
            <Button size="sm" variant="ghost" onClick={() => setShowAll(!showAll)}>
              {showAll ? t.showProblems : t.showAll}
            </Button>
            <Button className="ml-auto" onClick={run} disabled={pending || toImport === 0}>
              {fill(t.import, { n: toImport })}
            </Button>
          </div>
          {shown.length ? (
            <ul className="max-h-[28rem] divide-y overflow-y-auto rounded-xl border text-sm">
              {shown.slice(0, 300).map((c) => (
                <li key={c.row} className="flex gap-3 px-4 py-2.5">
                  {c.status === "error" ? (
                    <XCircle className="mt-0.5 size-4 shrink-0 text-red-600" aria-hidden />
                  ) : c.status === "warning" ? (
                    <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
                  ) : (
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden />
                  )}
                  <div className="min-w-0">
                    <p className="font-medium">
                      <span className="text-muted-foreground mr-2 tabular-nums">{c.row + 2}</span>
                      {c.label}
                      {c.duplicate ? (
                        <Badge tone="amber" className="ml-2">
                          {t.duplicate}
                        </Badge>
                      ) : null}
                    </p>
                    {c.messages.map((m, i) => (
                      <p key={i} className="text-muted-foreground text-xs">
                        {m}
                      </p>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      <section className="space-y-3">
        <h2 className="font-semibold">{t.recentTitle}</h2>
        {imports.length ? (
          <ul className="divide-y rounded-xl border">
            {imports.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
                <span className="font-medium">{b.fileName}</span>
                <span className="text-muted-foreground">
                  {formatDateTime(b.createdAt)} ·{" "}
                  {fill(t.recentLine, { n: b.imported, kind: t.kinds[b.kind], skipped: b.skipped })}
                </span>
                {b.undoneAt ? (
                  <Badge tone="slate" className="ml-auto">
                    {t.undoneLabel}
                  </Badge>
                ) : (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-destructive ml-auto h-7"
                    disabled={pending}
                    onClick={() => undo(b)}
                  >
                    {t.undo}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground text-sm">{t.recentEmpty}</p>
        )}
      </section>
    </div>
  );
}
