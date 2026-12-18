import { Timer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { messages } from "@/lib/i18n";
import { runningTimer } from "@/server/time";
import { HeaderTimer } from "./header-timer";

/** Loads the running timer for the header (streamed, so it never holds up the page). */
export async function TimerSlot({ ownerId }: { ownerId: string }) {
  return <HeaderTimer running={await runningTimer(ownerId)} />;
}

export function TimerFallback() {
  return (
    <Button variant="ghost" size="sm" disabled className="text-muted-foreground">
      <Timer /> <span className="hidden md:inline">{messages.time.start}</span>
    </Button>
  );
}
