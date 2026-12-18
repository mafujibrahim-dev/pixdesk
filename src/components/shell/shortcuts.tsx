"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { messages } from "@/lib/i18n";
import { isTyping, OPEN_SHORTCUTS, openSearch, QUICK_LINKS, toggleTimer } from "./shell-events";

const t = messages.shortcuts;

const SINGLE: Record<string, string> = {
  c: QUICK_LINKS.newClient,
  p: QUICK_LINKS.newProject,
  t: QUICK_LINKS.newTask,
  $: QUICK_LINKS.logPayment,
};
const GO: Record<string, string> = { d: "/dashboard", m: "/my-day", c: "/clients", p: "/projects" };

const LIST: [string[], string][] = [
  [["Ctrl", "K"], t.search],
  [["/"], t.search],
  [["C"], t.newClient],
  [["P"], t.newProject],
  [["T"], t.newTask],
  [["$"], t.logPayment],
  [["S"], t.timer],
  [["G", "D"], t.goDashboard],
  [["G", "M"], t.goMyDay],
  [["G", "C"], t.goClients],
  [["G", "P"], t.goProjects],
  [["?"], t.help],
];

/** Single-key shortcuts (off while typing) and the "?" help list. */
export function Shortcuts() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const pendingG = useRef(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
      // Leave keys alone while a dialog or menu is open.
      if (document.querySelector("[role=dialog], [role=menu], [role=alertdialog]")) return;
      // "$" is Shift+4 on most layouts; some keyboards report the digit with Shift held.
      const key = e.shiftKey && e.key === "4" ? "$" : e.key.toLowerCase();

      if (Date.now() - pendingG.current < 1200 && GO[key]) {
        pendingG.current = 0;
        e.preventDefault();
        router.push(GO[key]);
        return;
      }
      if (key === "g") {
        pendingG.current = Date.now();
        return;
      }
      if (e.key === "?") {
        e.preventDefault();
        setOpen(true);
      } else if (key === "s") {
        e.preventDefault();
        toggleTimer();
      } else if (key === "/") {
        e.preventDefault();
        openSearch();
      } else if (SINGLE[key]) {
        e.preventDefault();
        router.push(SINGLE[key]);
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_SHORTCUTS, onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_SHORTCUTS, onOpen);
    };
  }, [router]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{t.title}</DialogTitle>
          <DialogDescription className="sr-only">{t.title}</DialogDescription>
        </DialogHeader>
        <dl className="space-y-2 text-sm">
          {LIST.map(([keys, label]) => (
            <div key={label + keys.join()} className="flex items-center justify-between gap-4">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="flex items-center gap-1">
                {keys.map((k, i) => (
                  <span key={k} className="flex items-center gap-1">
                    {i > 0 && keys[0] === "G" ? (
                      <span className="text-muted-foreground text-xs">{t.then}</span>
                    ) : null}
                    <kbd className="bg-muted rounded border px-1.5 py-0.5 font-mono text-xs">
                      {k}
                    </kbd>
                  </span>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  );
}
