import { Badge, type BadgeTone } from "@/components/ui/misc";
import { messages } from "@/lib/i18n";

const TONES: Record<string, BadgeTone> = {
  draft: "slate",
  sent: "blue",
  partially_paid: "amber",
  paid: "green",
  void: "outline",
  overdue: "red",
};

/** Status from `displayStatus()`, so "overdue" shows instead of "sent" when it applies. */
export function InvoiceStatusBadge({ status }: { status: string }) {
  const label = messages.invoices.status[status as keyof typeof messages.invoices.status] ?? status;
  return <Badge tone={TONES[status] ?? "default"}>{label}</Badge>;
}
