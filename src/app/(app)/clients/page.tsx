import type { Metadata } from "next";
import { Suspense } from "react";
import { ClientsView } from "@/components/clients/clients-view";
import { requireOwner } from "@/lib/auth/session";
import { messages } from "@/lib/i18n";
import { leadSourceOptions, listClients } from "@/server/clients";

export const metadata: Metadata = { title: messages.clients.title };

export default async function ClientsPage() {
  const owner = await requireOwner();
  const [clients, leadSources] = await Promise.all([
    listClients(owner.id),
    leadSourceOptions(owner.id),
  ]);
  return (
    <div className="mx-auto w-full max-w-[1400px]">
      <Suspense>
        <ClientsView clients={clients} leadSources={leadSources} />
      </Suspense>
    </div>
  );
}
