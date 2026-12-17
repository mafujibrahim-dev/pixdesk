import type { Metadata } from "next";
import { requireOwner } from "@/lib/auth/session";
import { fill, messages } from "@/lib/i18n";
import { listTrash, purgeExpired, TRASH_DAYS } from "@/server/trash";
import { TrashList } from "./trash-list";

export const metadata: Metadata = { title: messages.trash.title };

export default async function TrashPage() {
  const owner = await requireOwner();
  // No scheduler until Phase 4: expired items are cleared whenever Trash is opened.
  await purgeExpired(owner.id);
  const items = await listTrash(owner.id);

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{messages.trash.title}</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          {fill(messages.trash.intro, { days: TRASH_DAYS })}
        </p>
      </div>
      <TrashList
        days={TRASH_DAYS}
        items={items.map((i) => ({ ...i, deletedAt: i.deletedAt.toISOString() }))}
      />
    </div>
  );
}
