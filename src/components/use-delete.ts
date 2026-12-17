"use client";

import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useConfirm } from "@/components/ui/confirm";
import { fill, messages } from "@/lib/i18n";
import { restoreItem, trashItem, type TrashRef } from "@/server/actions/trash";

const t = messages.trash;

/**
 * Delete flow used everywhere: confirm → move to Trash → toast with Undo (8 s).
 * Returns true if the item was deleted.
 */
export function useDelete() {
  const confirm = useConfirm();
  const router = useRouter();

  return async function remove(
    ref: TrashRef & { label: string },
    opts: { confirmBody?: string; onDeleted?: () => void } = {},
  ): Promise<boolean> {
    const ok = await confirm({
      title: fill(t.deleteTitle, { label: ref.label }),
      body: opts.confirmBody ?? t.deleteBody,
      confirmLabel: messages.common.delete,
      destructive: true,
    });
    if (!ok) return false;

    const res = await trashItem({ type: ref.type, id: ref.id });
    if (!res.ok) {
      toast.error(res.error);
      return false;
    }
    opts.onDeleted?.();
    router.refresh();
    toast(fill(t.moved, { label: ref.label }), {
      duration: 8000,
      action: {
        label: messages.common.undo,
        onClick: async () => {
          const r = await restoreItem({ type: ref.type, id: ref.id });
          if (r.ok) toast.success(fill(t.restored, { label: ref.label }));
          else toast.error(r.error);
          router.refresh();
        },
      },
    });
    return true;
  };
}
