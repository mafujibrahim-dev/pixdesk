import { ChevronLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { CsvImport } from "@/components/csv-import";
import { requireOwner } from "@/lib/auth/session";
import { messages } from "@/lib/i18n";
import { listImports } from "@/server/import";

export const metadata: Metadata = { title: messages.importer.title };

export default async function ImportPage() {
  const owner = await requireOwner();
  const imports = await listImports(owner.id);
  return (
    <div className="mx-auto w-full max-w-5xl space-y-6">
      <div className="space-y-1">
        <Link
          href="/settings/data"
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm"
        >
          <ChevronLeft className="size-4" aria-hidden /> {messages.data.title}
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">{messages.importer.title}</h1>
        <p className="text-muted-foreground text-sm">{messages.importer.body}</p>
      </div>
      <CsvImport imports={imports} />
    </div>
  );
}
