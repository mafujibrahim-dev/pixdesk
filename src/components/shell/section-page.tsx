import { EmptyState } from "@/components/empty-state";
import { NAV_ITEMS, type NavKey } from "@/config/nav";
import { messages } from "@/lib/i18n";

/** Placeholder page for a section: heading plus its empty state. */
export function SectionPage({ section }: { section: NavKey }) {
  const item = NAV_ITEMS.find((i) => i.key === section);
  if (!item) throw new Error(`Unknown section: ${section}`);
  const copy = messages.empty[section];

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">{item.label}</h1>
      <EmptyState
        icon={item.icon}
        title={copy.title}
        body={copy.body}
        cta={copy.cta}
        note={messages.common.phaseNote}
      />
    </div>
  );
}
