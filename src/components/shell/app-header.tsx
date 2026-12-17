import { Bell, LogOut, Plus, Search, Timer } from "lucide-react";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { messages } from "@/lib/i18n";
import { MobileNav } from "./mobile-nav";

const t = messages.header;

/**
 * Header: search, quick add, timer and notifications are placeholders until Phase 1/3.
 * They are disabled with a tooltip so nothing looks broken.
 */
export function AppHeader({ email }: { email: string }) {
  return (
    <header className="bg-background/95 supports-[backdrop-filter]:bg-background/70 sticky top-0 z-30 flex h-14 items-center gap-2 border-b px-3 backdrop-blur sm:px-4">
      <MobileNav />

      <button
        type="button"
        disabled
        title={t.comingSoon}
        className="text-muted-foreground hover:bg-accent flex h-9 min-w-0 flex-1 items-center gap-2 rounded-md border px-3 text-sm disabled:cursor-not-allowed sm:max-w-sm"
      >
        <Search className="size-4 shrink-0" aria-hidden />
        <span className="truncate">{t.search}</span>
        <kbd className="bg-muted ml-auto hidden rounded border px-1.5 font-mono text-[10px] sm:inline">
          {t.searchShortcut}
        </kbd>
      </button>

      <div className="ml-auto flex items-center gap-1">
        <Button size="sm" disabled title={t.comingSoon} className="hidden sm:inline-flex">
          <Plus /> {t.quickAdd}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled
          title={t.comingSoon}
          className="text-muted-foreground hidden md:inline-flex"
        >
          <Timer /> {t.timer}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          disabled
          title={t.comingSoon}
          aria-label={t.notifications}
        >
          <Bell />
        </Button>
        <ThemeToggle />
        <form action="/auth/signout" method="post">
          <Button
            type="submit"
            variant="ghost"
            size="icon"
            aria-label={t.signOut}
            title={`${t.signOut} (${email})`}
          >
            <LogOut />
          </Button>
        </form>
      </div>
    </header>
  );
}
