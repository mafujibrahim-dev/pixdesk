import { Trash2 } from "lucide-react";
import Link from "next/link";
import { SectionPage } from "@/components/shell/section-page";
import { messages } from "@/lib/i18n";

export default function SettingsPage() {
  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <SectionPage section="settings" />
      <Link
        href="/settings/trash"
        className="hover:bg-accent flex items-center gap-3 rounded-xl border p-4 transition-colors"
      >
        <Trash2 className="text-muted-foreground size-5" aria-hidden />
        <div>
          <p className="font-medium">{messages.trash.title}</p>
          <p className="text-muted-foreground text-sm">{messages.trash.emptyBody}</p>
        </div>
      </Link>
    </div>
  );
}
