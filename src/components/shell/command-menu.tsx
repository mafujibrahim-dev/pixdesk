"use client";

import { Command } from "cmdk";
import {
  CalendarCheck,
  CheckSquare,
  FileText,
  FolderKanban,
  LayoutDashboard,
  Loader2,
  type LucideIcon,
  NotebookPen,
  Plus,
  Receipt,
  Search,
  Timer,
  Users,
  Wallet,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { fill, messages } from "@/lib/i18n";
import { searchAction } from "@/server/actions/shell";
import type { SearchHit } from "@/server/search";
import { OPEN_SEARCH, QUICK_LINKS } from "./shell-events";

const t = messages.search;
const ICONS: Record<SearchHit["type"], LucideIcon> = {
  client: Users,
  project: FolderKanban,
  task: CheckSquare,
  note: NotebookPen,
  invoice: FileText,
};
const ORDER: SearchHit["type"][] = ["client", "invoice", "project", "task", "note"];

type Shortcut = { label: string; href: string; icon: LucideIcon };
const ACTIONS: Shortcut[] = [
  { label: messages.header.newClient, href: QUICK_LINKS.newClient, icon: Plus },
  { label: messages.header.newProject, href: QUICK_LINKS.newProject, icon: Plus },
  { label: messages.header.newTask, href: QUICK_LINKS.newTask, icon: Plus },
  { label: messages.header.logPayment, href: QUICK_LINKS.logPayment, icon: Plus },
  { label: messages.header.newInvoice, href: QUICK_LINKS.newInvoice, icon: Plus },
  { label: messages.header.newExpense, href: QUICK_LINKS.newExpense, icon: Plus },
  { label: messages.header.logTime, href: QUICK_LINKS.logTime, icon: Plus },
];
const GO: Shortcut[] = [
  { label: messages.nav.dashboard, href: "/dashboard", icon: LayoutDashboard },
  { label: messages.nav.myDay, href: "/my-day", icon: CalendarCheck },
  { label: messages.nav.clients, href: "/clients", icon: Users },
  { label: messages.nav.projects, href: "/projects", icon: FolderKanban },
  { label: messages.nav.time, href: "/time", icon: Timer },
  { label: messages.nav.invoices, href: "/invoices", icon: FileText },
  { label: messages.nav.payments, href: "/payments", icon: Wallet },
  { label: messages.nav.expenses, href: "/expenses", icon: Receipt },
];

/** Ctrl/Cmd+K palette: live search plus quick actions. */
export function CommandMenu() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const request = useRef(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_SEARCH, onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_SEARCH, onOpen);
    };
  }, []);

  useEffect(() => {
    const query = q.trim();
    const id = ++request.current;
    if (!query) {
      setHits([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const timer = setTimeout(async () => {
      const res = await searchAction({ q: query });
      if (id !== request.current) return; // a newer search started
      setHits(res.ok ? res.data : []);
      setLoading(false);
    }, 200);
    return () => clearTimeout(timer);
  }, [q]);

  const go = (href: string) => {
    setOpen(false);
    setQ("");
    router.push(href);
  };

  const query = q.trim().toLowerCase();
  const match = (s: Shortcut) => !query || s.label.toLowerCase().includes(query);
  const actions = ACTIONS.filter(match);
  const goTo = GO.filter(match);
  // Keys in display order; the first one is highlighted so Enter opens it.
  const keys = [
    ...ORDER.flatMap((type) => hits.filter((h) => h.type === type).map((h) => `${type}-${h.id}`)),
    ...actions.map((a) => `action-${a.href}`),
    ...goTo.map((a) => `go-${a.href}`),
  ];
  const first = keys[0] ?? "";
  const [selected, setSelected] = useState("");
  // Reset the highlight when the result list changes.
  const [shownFirst, setShownFirst] = useState(first);
  if (shownFirst !== first) {
    setShownFirst(first);
    setSelected(first);
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="top-[15%] max-w-xl translate-y-0 gap-0 overflow-hidden p-0">
        <DialogTitle className="sr-only">{t.label}</DialogTitle>
        <DialogDescription className="sr-only">{t.hint}</DialogDescription>
        <Command
          shouldFilter={false}
          label={t.label}
          value={selected || first}
          onValueChange={setSelected}
          className="flex flex-col"
        >
          <div className="flex items-center gap-2 border-b px-3">
            {loading ? (
              <Loader2 className="text-muted-foreground size-4 animate-spin" aria-hidden />
            ) : (
              <Search className="text-muted-foreground size-4" aria-hidden />
            )}
            <Command.Input
              value={q}
              onValueChange={setQ}
              placeholder={t.placeholder}
              className="placeholder:text-muted-foreground h-12 flex-1 bg-transparent text-sm outline-none"
            />
          </div>
          <Command.List className="max-h-[60vh] overflow-y-auto p-2">
            {query && !loading && hits.length === 0 && !actions.length && !goTo.length ? (
              <p className="text-muted-foreground py-6 text-center text-sm">
                {fill(t.empty, { q: q.trim() })}
              </p>
            ) : null}
            {ORDER.map((type) => {
              const group = hits.filter((h) => h.type === type);
              if (!group.length) return null;
              const Icon = ICONS[type];
              return (
                <Group key={type} heading={t.groups[type]}>
                  {group.map((h) => (
                    <Item
                      key={`${type}-${h.id}`}
                      value={`${type}-${h.id}`}
                      onSelect={() => go(h.href)}
                    >
                      <Icon className="text-muted-foreground size-4 shrink-0" aria-hidden />
                      <span className="truncate">{h.title}</span>
                      {h.sub ? (
                        <span className="text-muted-foreground ml-auto truncate pl-3 text-xs">
                          {h.sub}
                        </span>
                      ) : null}
                    </Item>
                  ))}
                </Group>
              );
            })}
            {actions.length ? (
              <Group heading={t.groups.actions}>
                {actions.map((a) => (
                  <Item key={a.href} value={`action-${a.href}`} onSelect={() => go(a.href)}>
                    <a.icon className="text-muted-foreground size-4" aria-hidden />
                    {a.label}
                  </Item>
                ))}
              </Group>
            ) : null}
            {goTo.length ? (
              <Group heading={t.groups.go}>
                {goTo.map((a) => (
                  <Item key={a.href} value={`go-${a.href}`} onSelect={() => go(a.href)}>
                    <a.icon className="text-muted-foreground size-4" aria-hidden />
                    {a.label}
                  </Item>
                ))}
              </Group>
            ) : null}
          </Command.List>
        </Command>
      </DialogContent>
    </Dialog>
  );
}

function Group({ heading, children }: { heading: string; children: React.ReactNode }) {
  return (
    <Command.Group
      heading={heading}
      className="[&_[cmdk-group-heading]]:text-muted-foreground mb-1 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium"
    >
      {children}
    </Command.Group>
  );
}

function Item({
  value,
  onSelect,
  children,
}: {
  value: string;
  onSelect: () => void;
  children: React.ReactNode;
}) {
  return (
    <Command.Item
      value={value}
      onSelect={onSelect}
      className="data-[selected=true]:bg-accent flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm"
    >
      {children}
    </Command.Item>
  );
}
