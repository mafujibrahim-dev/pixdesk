"use client";

import { Kanban, List, Plus, Users } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/misc";
import { countryName, flag } from "@/lib/countries";
import { fill, messages } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { ClientRow } from "@/server/clients";
import { ClientBoard } from "./client-board";
import { ClientFormDialog } from "./client-form";
import { ClientList } from "./client-list";

const t = messages.clients;

export function ClientsView({
  clients,
  leadSources,
}: {
  clients: ClientRow[];
  leadSources: { id: string; name: string }[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const view = params.get("view") === "list" ? "list" : "board";
  const [formOpen, setFormOpen] = useState(false);

  const [q, setQ] = useState("");
  const [source, setSource] = useState("");
  const [tag, setTag] = useState("");
  const [country, setCountry] = useState("");
  const [showLost, setShowLost] = useState(false);

  // ?new=1 (quick add, keyboard shortcut) opens the form once.
  useEffect(() => {
    if (params.get("new") === "1") {
      setFormOpen(true);
      const next = new URLSearchParams(params);
      next.delete("new");
      // Not router.replace: right after a navigation it can stall Next's router queue.
      window.history.replaceState(null, "", `${pathname}${next.size ? `?${next}` : ""}`);
    }
  }, [params, pathname]);

  const allTags = useMemo(() => [...new Set(clients.flatMap((c) => c.tags))].sort(), [clients]);
  const countries = useMemo(
    () => [...new Set(clients.map((c) => c.country).filter(Boolean) as string[])].sort(),
    [clients],
  );

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return clients.filter(
      (c) =>
        (!needle || [c.name, c.company, c.email].some((x) => x?.toLowerCase().includes(needle))) &&
        (!source || c.leadSourceId === source) &&
        (!tag || c.tags.includes(tag)) &&
        (!country || c.country === country) &&
        (view === "board" || showLost || c.stage !== "lost"),
    );
  }, [clients, q, source, tag, country, showLost, view]);

  const hasFilters = Boolean(q || source || tag || country);

  const setView = (v: "board" | "list") => {
    const next = new URLSearchParams(params);
    if (v === "list") next.set("view", "list");
    else next.delete("view");
    router.replace(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-2xl font-semibold tracking-tight">{t.title}</h1>
        <div className="bg-muted inline-flex rounded-lg p-1" role="group">
          {(["board", "list"] as const).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => setView(v)}
              className={cn(
                "inline-flex h-7 items-center gap-1.5 rounded-md px-3 text-sm font-medium",
                view === v ? "bg-background shadow-sm" : "text-muted-foreground",
              )}
            >
              {v === "board" ? <Kanban className="size-4" /> : <List className="size-4" />}
              {v === "board" ? t.board : t.list}
            </button>
          ))}
        </div>
        <Button onClick={() => setFormOpen(true)}>
          <Plus /> {t.add}
        </Button>
      </div>

      {clients.length === 0 ? (
        <div className="flex flex-col items-center rounded-xl border border-dashed px-6 py-16 text-center">
          <Users className="text-muted-foreground mb-3 size-8" aria-hidden />
          <h2 className="text-lg font-semibold">{messages.empty.clients.title}</h2>
          <p className="text-muted-foreground mt-1 max-w-sm text-sm">
            {messages.empty.clients.body}
          </p>
          <Button className="mt-6" onClick={() => setFormOpen(true)}>
            {messages.empty.clients.cta}
          </Button>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={messages.header.search}
              aria-label={messages.header.search}
              className="h-8 w-full sm:w-56"
            />
            <Select
              className="h-8 w-auto"
              value={source}
              onChange={(e) => setSource(e.target.value)}
              aria-label={t.fields.leadSource}
            >
              <option value="">{t.allSources}</option>
              {leadSources.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
            {allTags.length ? (
              <Select
                className="h-8 w-auto"
                value={tag}
                onChange={(e) => setTag(e.target.value)}
                aria-label={t.fields.tags}
              >
                <option value="">{t.allTags}</option>
                {allTags.map((x) => (
                  <option key={x} value={x}>
                    {x}
                  </option>
                ))}
              </Select>
            ) : null}
            <Select
              className="h-8 w-auto"
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              aria-label={t.fields.country}
            >
              <option value="">{t.allCountries}</option>
              {countries.map((x) => (
                <option key={x} value={x}>
                  {flag(x)} {countryName(x)}
                </option>
              ))}
            </Select>
            <label className="text-muted-foreground inline-flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="accent-primary size-4"
                checked={showLost}
                onChange={(e) => setShowLost(e.target.checked)}
              />
              {t.showLost}
            </label>
            {hasFilters ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setQ("");
                  setSource("");
                  setTag("");
                  setCountry("");
                }}
              >
                {t.clearFilters}
              </Button>
            ) : null}
            <span className="text-muted-foreground ml-auto text-xs">
              {fill(t.count, { n: filtered.length })}
            </span>
          </div>

          {filtered.length === 0 ? (
            <p className="text-muted-foreground rounded-xl border border-dashed p-8 text-center text-sm">
              {t.noMatches}
            </p>
          ) : view === "board" ? (
            <ClientBoard clients={filtered} showLost={showLost} />
          ) : (
            <ClientList clients={filtered} />
          )}
        </>
      )}

      <ClientFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        client={null}
        leadSources={leadSources}
        onSaved={(id) => router.push(`/clients/${id}`)}
      />
    </div>
  );
}
