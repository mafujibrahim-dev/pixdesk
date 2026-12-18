import { ArrowLeft, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActivityFeed } from "@/components/activity-feed";
import { ClientHeader } from "@/components/clients/client-header";
import { VaultPanel } from "@/components/clients/vault-panel";
import { ClientMoney } from "@/components/money/client-money";
import { LinksPanel } from "@/components/links-panel";
import { NotesPanel } from "@/components/notes-panel";
import { ProjectSummaryList } from "@/components/projects/project-summary-list";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/misc";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { requireOwner } from "@/lib/auth/session";
import { countryName, flag } from "@/lib/countries";
import { formatDate } from "@/lib/format";
import { fill, messages } from "@/lib/i18n";
import { formatMoney } from "@/lib/money";
import { todayKey } from "@/lib/time";
import { getClient, leadSourceOptions } from "@/server/clients";
import { clientMoney } from "@/server/money-summary";
import { listProjects } from "@/server/projects";
import { listActivity, listLinks, listNotes } from "@/server/related";
import { listVault, unlockedUntil, vaultReady } from "@/server/vault";

const t = messages.clientPage;
const f = messages.clients.fields;

type Props = { params: Promise<{ id: string }> };

const isUuid = (v: string) => /^[0-9a-f-]{36}$/i.test(v);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const owner = await requireOwner();
  const client = isUuid(id) ? await getClient(owner.id, id) : null;
  return { title: client?.name ?? messages.clients.title };
}

export default async function ClientPage({ params }: Props) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const owner = await requireOwner();
  const client = await getClient(owner.id, id);
  if (!client) notFound();

  const [notes, links, projects, activity, leadSources, money, vault, until] = await Promise.all([
    listNotes(owner.id, id),
    listLinks(owner.id, { clientId: id }),
    listProjects(owner.id, { clientId: id }),
    listActivity(owner.id, { clientId: id, limit: 50 }),
    leadSourceOptions(owner.id),
    clientMoney(owner.id, id, todayKey()),
    listVault(owner.id, id),
    unlockedUntil(owner.id),
  ]);

  const details: [string, React.ReactNode][] = [
    [
      f.email,
      client.email ? (
        <a href={`mailto:${client.email}`} className="hover:underline">
          {client.email}
        </a>
      ) : null,
    ],
    [f.phone, client.phone],
    [
      f.website,
      client.website ? (
        <a
          href={client.website}
          target="_blank"
          rel="noopener noreferrer"
          className="hover:underline"
        >
          {client.website.replace(/^https?:\/\//, "")}
        </a>
      ) : null,
    ],
    [f.country, client.country ? `${flag(client.country)} ${countryName(client.country)}` : null],
    [f.timezone, client.timezone],
    [t.source, client.leadSource],
    [
      f.expectedValue,
      client.expectedMinor && client.expectedCurrency
        ? `${formatMoney(BigInt(client.expectedMinor), client.expectedCurrency)} (${messages.clients.expected})`
        : null,
    ],
    [
      t.tags,
      client.tags.length ? (
        <span className="flex flex-wrap gap-1">
          {client.tags.map((x) => (
            <Badge key={x}>{x}</Badge>
          ))}
        </span>
      ) : null,
    ],
  ];

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6">
      <Link
        href="/clients"
        className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm"
      >
        <ArrowLeft className="size-4" /> {t.back}
      </Link>

      <ClientHeader client={client} leadSources={leadSources} />

      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">{t.overview}</TabsTrigger>
          <TabsTrigger value="notes">
            {t.notes} {notes.length ? <Badge>{notes.length}</Badge> : null}
          </TabsTrigger>
          <TabsTrigger value="links">
            {t.links} {links.length ? <Badge>{links.length}</Badge> : null}
          </TabsTrigger>
          <TabsTrigger value="access">
            {messages.vault.tab}{" "}
            {vault.length ? <Badge>{vault.filter((v) => !v.revokedOn).length}</Badge> : null}
          </TabsTrigger>
          <TabsTrigger value="activity">{t.activity}</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-6">
          <ClientMoney clientId={client.id} money={money} />
          <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold">{t.projects}</h2>
                <Button asChild size="sm" variant="outline">
                  <Link href={`/projects?new=1&client=${client.id}`}>
                    <Plus /> {t.newProject}
                  </Link>
                </Button>
              </div>
              {projects.length ? (
                <ProjectSummaryList projects={projects} />
              ) : (
                <div className="rounded-lg border border-dashed p-6 text-center text-sm">
                  <p className="text-muted-foreground">{t.noProjects}</p>
                  <Button asChild size="sm" className="mt-3">
                    <Link href={`/projects?new=1&client=${client.id}`}>
                      {messages.empty.projects.cta}
                    </Link>
                  </Button>
                </div>
              )}
            </section>
            <section className="space-y-3">
              <h2 className="font-semibold">{t.details}</h2>
              <dl className="grid gap-2 rounded-lg border p-4 text-sm">
                {details
                  .filter(([, value]) => value)
                  .map(([label, value]) => (
                    <div key={label} className="grid grid-cols-[110px_1fr] gap-2">
                      <dt className="text-muted-foreground">{label}</dt>
                      <dd className="min-w-0 break-words">{value}</dd>
                    </div>
                  ))}
                <div className="text-muted-foreground border-t pt-2 text-xs">
                  {fill(t.created, { date: formatDate(client.createdAt) })}
                </div>
              </dl>
            </section>
          </div>
        </TabsContent>

        <TabsContent value="notes">
          <NotesPanel clientId={client.id} notes={notes} />
        </TabsContent>
        <TabsContent value="links">
          <LinksPanel parent={{ clientId: client.id }} links={links} />
        </TabsContent>
        <TabsContent value="access">
          <VaultPanel
            clientId={client.id}
            entries={vault}
            ready={vaultReady()}
            unlockedUntil={until}
          />
        </TabsContent>
        <TabsContent value="activity">
          <ActivityFeed items={activity} empty={t.noActivity} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
