import { Suspense, type ReactNode } from "react";
import { AppProviders } from "@/components/app-providers";
import { AppHeader } from "@/components/shell/app-header";
import { BellFallback } from "@/components/shell/bell-menu";
import { Brand } from "@/components/shell/brand";
import { CommandMenu } from "@/components/shell/command-menu";
import { NavLinks } from "@/components/shell/nav-links";
import { NotificationBell } from "@/components/shell/notification-bell";
import { Shortcuts } from "@/components/shell/shortcuts";
import { TimerFallback, TimerSlot } from "@/components/time/timer-slot";
import { requireOwner } from "@/lib/auth/session";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const owner = await requireOwner();

  return (
    <AppProviders>
      <div className="flex min-h-dvh">
        <aside className="bg-sidebar sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r lg:flex">
          <div className="flex h-14 items-center border-b">
            <Brand />
          </div>
          <div className="flex-1 overflow-y-auto">
            <NavLinks />
          </div>
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          <AppHeader
            email={owner.email}
            timer={
              <Suspense fallback={<TimerFallback />}>
                <TimerSlot ownerId={owner.id} />
              </Suspense>
            }
            bell={
              <Suspense fallback={<BellFallback />}>
                <NotificationBell ownerId={owner.id} />
              </Suspense>
            }
          />
          <main className="flex-1 p-4 sm:p-6">{children}</main>
        </div>
      </div>
      <CommandMenu />
      <Shortcuts />
    </AppProviders>
  );
}
