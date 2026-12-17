import { LayoutGrid } from "lucide-react";
import Link from "next/link";
import { messages } from "@/lib/i18n";

export function Brand() {
  return (
    <Link href="/dashboard" className="flex items-center gap-2 px-6 font-semibold">
      <LayoutGrid className="text-primary size-5" aria-hidden />
      {messages.app.name}
    </Link>
  );
}
