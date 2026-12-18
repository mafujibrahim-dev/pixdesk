"use client";

import {
  FileText,
  FolderKanban,
  Keyboard,
  ListPlus,
  Plus,
  Receipt,
  Search,
  Timer,
  UserPlus,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { messages } from "@/lib/i18n";
import { openSearch, openShortcuts, QUICK_LINKS } from "./shell-events";

const t = messages.header;

export function SearchButton() {
  return (
    <button
      type="button"
      onClick={openSearch}
      className="text-muted-foreground hover:bg-accent flex h-9 min-w-0 flex-1 items-center gap-2 rounded-md border px-3 text-sm sm:max-w-sm"
    >
      <Search className="size-4 shrink-0" aria-hidden />
      <span className="truncate">{t.search}</span>
      <kbd className="bg-muted ml-auto hidden rounded border px-1.5 font-mono text-[10px] sm:inline">
        {t.searchShortcut}
      </kbd>
    </button>
  );
}

export function QuickAddMenu() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" className="hidden sm:inline-flex">
          <Plus /> {t.quickAdd}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem asChild>
          <Link href={QUICK_LINKS.newClient}>
            <UserPlus /> {t.newClient}
            <kbd className="text-muted-foreground ml-auto pl-4 font-mono text-xs">C</kbd>
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href={QUICK_LINKS.newProject}>
            <FolderKanban /> {t.newProject}
            <kbd className="text-muted-foreground ml-auto pl-4 font-mono text-xs">P</kbd>
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href={QUICK_LINKS.newTask}>
            <ListPlus /> {t.newTask}
            <kbd className="text-muted-foreground ml-auto pl-4 font-mono text-xs">T</kbd>
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href={QUICK_LINKS.logPayment}>
            <Wallet /> {t.logPayment}
            <kbd className="text-muted-foreground ml-auto pl-4 font-mono text-xs">$</kbd>
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href={QUICK_LINKS.newInvoice}>
            <FileText /> {t.newInvoice}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href={QUICK_LINKS.newExpense}>
            <Receipt /> {t.newExpense}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href={QUICK_LINKS.logTime}>
            <Timer /> {t.logTime}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={openShortcuts}>
          <Keyboard /> {t.shortcuts}
          <kbd className="text-muted-foreground ml-auto pl-4 font-mono text-xs">?</kbd>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
