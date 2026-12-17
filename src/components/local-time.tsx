"use client";

import { Clock } from "lucide-react";
import { useEffect, useState } from "react";
import { cityOf } from "@/lib/countries";
import { fill, messages } from "@/lib/i18n";
import { localTimeLabel } from "@/lib/time";
import { cn } from "@/lib/utils";

/** "14:05 in London", refreshed every minute. */
export function LocalTime({ tz, className }: { tz: string | null; className?: string }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);
  if (!tz) return null;
  let time: string;
  try {
    time = localTimeLabel(tz, now);
  } catch {
    return null;
  }
  return (
    <span
      suppressHydrationWarning
      className={cn("text-muted-foreground inline-flex items-center gap-1 text-xs", className)}
    >
      <Clock className="size-3" aria-hidden />
      {fill(messages.clients.localTime, { time, city: cityOf(tz) })}
    </span>
  );
}
