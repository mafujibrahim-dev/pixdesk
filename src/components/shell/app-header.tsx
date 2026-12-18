import { LogOut } from "lucide-react";
import type { ReactNode } from "react";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { messages } from "@/lib/i18n";
import { QuickAddMenu, SearchButton } from "./header-actions";
import { MobileNav } from "./mobile-nav";

const t = messages.header;

/** Header: search, quick add, timer, notifications. */
export function AppHeader({
  email,
  bell,
  timer,
}: {
  email: string;
  bell: ReactNode;
  timer: ReactNode;
}) {
  return (
    <header className="bg-background/95 supports-[backdrop-filter]:bg-background/70 sticky top-0 z-30 flex h-14 items-center gap-2 border-b px-3 backdrop-blur sm:px-4">
      <MobileNav />
      <SearchButton />
      <div className="ml-auto flex items-center gap-1">
        <QuickAddMenu />
        {timer}
        {bell}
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
