import "server-only";
import { and, asc, desc, eq, ilike, isNull, or, sql } from "drizzle-orm";
import { displayStatus } from "@/lib/invoice";
import { messages } from "@/lib/i18n";
import { formatMoney, type Currency } from "@/lib/money";
import { likePattern, prefixPattern, snippet } from "@/lib/search-text";
import { todayKey } from "@/lib/time";
import { db, live, schema as s } from "./core";

export type SearchHit = {
  type: "client" | "project" | "task" | "note" | "invoice";
  id: string;
  title: string;
  sub: string | null;
  href: string;
};

const PER_TYPE = 6;

/**
 * Partial, case-insensitive match on client name/company/email, project and task
 * titles, and note text. The pg_trgm indexes make this fast past 3 characters.
 */
export async function search(ownerId: string, raw: string): Promise<SearchHit[]> {
  const q = raw.trim();
  if (!q) return [];
  const like = likePattern(q);
  // Exact-prefix matches first, then shorter names.
  const rank = (col: Parameters<typeof ilike>[0]) =>
    sql`case when ${col} ilike ${prefixPattern(q)} then 0 else 1 end`;

  const [clients, projects, tasks, notes, invoices] = await Promise.all([
    db
      .select({
        id: s.clients.id,
        name: s.clients.name,
        company: s.clients.company,
        email: s.clients.email,
      })
      .from(s.clients)
      .where(
        and(
          live(s.clients, ownerId),
          or(
            ilike(s.clients.name, like),
            ilike(s.clients.company, like),
            ilike(s.clients.email, like),
          ),
        ),
      )
      .orderBy(rank(s.clients.name), asc(sql`length(${s.clients.name})`))
      .limit(PER_TYPE),
    db
      .select({ id: s.projects.id, title: s.projects.title, client: s.clients.name })
      .from(s.projects)
      .innerJoin(s.clients, eq(s.clients.id, s.projects.clientId))
      .where(and(live(s.projects, ownerId), ilike(s.projects.title, like)))
      .orderBy(rank(s.projects.title), asc(sql`length(${s.projects.title})`))
      .limit(PER_TYPE),
    db
      .select({
        id: s.tasks.id,
        title: s.tasks.title,
        projectId: s.tasks.projectId,
        project: s.projects.title,
      })
      .from(s.tasks)
      .leftJoin(s.projects, eq(s.projects.id, s.tasks.projectId))
      .where(
        and(
          live(s.tasks, ownerId),
          or(isNull(s.tasks.projectId), isNull(s.projects.deletedAt)),
          ilike(s.tasks.title, like),
        ),
      )
      .orderBy(rank(s.tasks.title), asc(sql`length(${s.tasks.title})`))
      .limit(PER_TYPE),
    db
      .select({
        id: s.clientNotes.id,
        body: s.clientNotes.body,
        clientId: s.clientNotes.clientId,
        client: s.clients.name,
      })
      .from(s.clientNotes)
      .innerJoin(s.clients, eq(s.clients.id, s.clientNotes.clientId))
      .where(and(live(s.clientNotes, ownerId), ilike(s.clientNotes.body, like)))
      .limit(4),
    // Invoices by number ("2027-004", "pix-2027") or by client name.
    db
      .select({
        id: s.invoices.id,
        number: s.invoices.number,
        status: s.invoices.status,
        dueDate: s.invoices.dueDate,
        total: s.invoices.totalMinor,
        currency: s.invoices.currency,
        client: s.clients.name,
      })
      .from(s.invoices)
      .innerJoin(s.clients, eq(s.clients.id, s.invoices.clientId))
      .where(
        and(
          live(s.invoices, ownerId),
          or(ilike(s.invoices.number, like), ilike(s.clients.name, like)),
        ),
      )
      .orderBy(rank(s.invoices.number), desc(s.invoices.issueDate))
      .limit(PER_TYPE),
  ]);
  const today = todayKey();

  return [
    ...clients.map((c) => ({
      type: "client" as const,
      id: c.id,
      title: c.name,
      sub: [c.company, c.email].filter(Boolean).join(" · ") || null,
      href: `/clients/${c.id}`,
    })),
    ...projects.map((p) => ({
      type: "project" as const,
      id: p.id,
      title: p.title,
      sub: p.client,
      href: `/projects/${p.id}`,
    })),
    ...tasks.map((t) => ({
      type: "task" as const,
      id: t.id,
      title: t.title,
      sub: t.project,
      href: t.projectId ? `/projects/${t.projectId}` : "/projects?view=personal",
    })),
    ...notes.map((n) => ({
      type: "note" as const,
      id: n.id,
      title: snippet(n.body, q),
      sub: n.client,
      href: `/clients/${n.clientId}`,
    })),
    ...invoices.map((inv) => ({
      type: "invoice" as const,
      id: inv.id,
      title: `${inv.number} · ${formatMoney(inv.total, inv.currency as Currency)}`,
      sub: `${inv.client} · ${
        messages.invoices.status[
          displayStatus(inv.status, inv.dueDate, today) as keyof typeof messages.invoices.status
        ]
      }`,
      href: `/invoices/${inv.id}`,
    })),
  ];
}
