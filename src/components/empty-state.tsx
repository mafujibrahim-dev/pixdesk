import type { LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Every empty list shows what will appear and one clear action. */
export function EmptyState({
  icon: Icon,
  title,
  body,
  cta,
  note,
}: {
  icon: LucideIcon;
  title: string;
  body: string;
  cta: string;
  note?: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-16 text-center">
      <div className="bg-muted mb-4 flex size-12 items-center justify-center rounded-full">
        <Icon className="text-muted-foreground size-6" aria-hidden />
      </div>
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="text-muted-foreground mt-1 max-w-sm text-sm">{body}</p>
      {/* Actions are wired up in the phase that builds each section. */}
      <Button className="mt-6" disabled={Boolean(note)} title={note}>
        {cta}
      </Button>
      {note ? <p className="text-muted-foreground mt-3 text-xs">{note}</p> : null}
    </div>
  );
}
