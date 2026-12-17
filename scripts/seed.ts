/**
 * Fills the owner's account with realistic fake data for development.
 *
 *   pnpm db:seed            # refuses if clients already exist
 *   pnpm db:seed --reset    # replaces earlier demo data (real data is never touched)
 *   pnpm db:unseed          # removes all demo data
 *
 * Run `pnpm owner:create` first. All names, emails and phone numbers are fictional
 * (UK numbers use Ofcom's 07700 900xxx drama range, US numbers use 555-01xx).
 */
import { and, eq, sql as dsql } from "drizzle-orm";
import { localDateKey, localDayBounds } from "../src/lib/time";
import { markCreatedInThisTransactionAsDemo, removeDemoData } from "./demo";
import { seedMoney } from "./demo-money";
import { connect, findUserId, requireEnv, schema } from "./lib";

const s = schema;

type Stage = (typeof s.clientStage.enumValues)[number];

type SeedClient = {
  key: string;
  name: string;
  company: string;
  website: string;
  email: string;
  phone: string;
  phoneCountry: string;
  country: string;
  timezone: string;
  source: string;
  stage: Stage;
  lostReason?: string;
  expected?: { minor: bigint; currency: string };
  followUpInDays?: number;
  tags: string[];
  notes: string[];
};

const CLIENTS: SeedClient[] = [
  {
    key: "harbour",
    name: "Olivia Bennett",
    company: "Harbour & Co Candles",
    website: "https://harbourandco.example",
    email: "olivia@harbourandco.example",
    phone: "+447700900123",
    phoneCountry: "GB",
    country: "GB",
    timezone: "Europe/London",
    source: "Upwork",
    stage: "won",
    tags: ["shopify", "ecommerce"],
    notes: ["Shopify store, ~400 orders/month. Wants GA4 purchase tracking fixed before Q1 sale."],
  },
  {
    key: "northfield",
    name: "James Whitaker",
    company: "Northfield Dental Group",
    website: "https://northfielddental.example",
    email: "james.w@northfielddental.example",
    phone: "+447700900456",
    phoneCountry: "GB",
    country: "GB",
    timezone: "Europe/London",
    source: "Referral",
    stage: "proposal_sent",
    expected: { minor: 180000n, currency: "GBP" },
    followUpInDays: 0,
    tags: ["lead-gen", "google-ads"],
    notes: ["Referred by Olivia. 6 clinics, wants call tracking + Google Ads lead-form CAPI."],
  },
  {
    key: "kettle",
    name: "Priya Shah",
    company: "Kettle Lane Coffee Roasters",
    website: "https://kettlelane.example",
    email: "priya@kettlelane.example",
    phone: "+447700900789",
    phoneCountry: "GB",
    country: "GB",
    timezone: "Europe/London",
    source: "LinkedIn",
    stage: "opportunity",
    expected: { minor: 90000n, currency: "GBP" },
    followUpInDays: 2,
    tags: ["subscriptions", "ecommerce"],
    notes: ["Replied to LinkedIn post about server-side tagging. Call booked for next week."],
  },
  {
    key: "brightpath",
    name: "Marcus Reed",
    company: "Brightpath Solar",
    website: "https://brightpathsolar.example",
    email: "marcus@brightpathsolar.example",
    phone: "+13125550142",
    phoneCountry: "US",
    country: "US",
    timezone: "America/Chicago",
    source: "Upwork",
    stage: "won",
    tags: ["lead-gen", "meta", "retainer"],
    notes: [
      "Solar installer in Illinois. Meta leads are junk; wants CAPI with lead quality events.",
      "Agreed monthly Google Ads management retainer from January.",
    ],
  },
  {
    key: "mesa",
    name: "Hannah Lopez",
    company: "Mesa Pet Supply",
    website: "https://mesapets.example",
    email: "hannah@mesapets.example",
    // Deliberately a UK number on a US client: Phase 1 must show a country mismatch warning.
    phone: "+447700900321",
    phoneCountry: "GB",
    country: "US",
    timezone: "America/Phoenix",
    source: "Fiverr",
    stage: "new_lead",
    expected: { minor: 35000n, currency: "USD" },
    followUpInDays: -1,
    tags: ["woocommerce"],
    notes: ["Fiverr message: GA4 shows double purchases on WooCommerce."],
  },
  {
    key: "vogel",
    name: "Lukas Vogel",
    company: "Vogel Outdoor GmbH",
    website: "https://vogel-outdoor.example",
    email: "lukas@vogel-outdoor.example",
    phone: "+493012345678",
    phoneCountry: "DE",
    country: "DE",
    timezone: "Europe/Berlin",
    source: "Cold outreach",
    stage: "won",
    tags: ["google-ads", "eu", "vat"],
    notes: ["Needs invoices with VAT ID. Audit done, open to a follow-up Shopping campaign build."],
  },
  {
    key: "lumen",
    name: "Sanne de Vries",
    company: "Lumen Studio B.V.",
    website: "https://lumenstudio.example",
    email: "sanne@lumenstudio.example",
    phone: "+31201234567",
    phoneCountry: "NL",
    country: "NL",
    timezone: "Europe/Amsterdam",
    source: "Website",
    stage: "lost",
    lostReason: "Budget too low",
    expected: { minor: 120000n, currency: "EUR" },
    tags: ["agency"],
    notes: ["Wanted full tracking audit for €300. Declined; offered a smaller GTM health check."],
  },
  {
    key: "threads",
    name: "Tanvir Ahmed",
    company: "Dhaka Threads",
    website: "https://dhakathreads.example",
    email: "tanvir@dhakathreads.example",
    phone: "+8801712345678",
    phoneCountry: "BD",
    country: "BD",
    timezone: "Asia/Dhaka",
    source: "Facebook",
    stage: "opportunity",
    expected: { minor: 4000000n, currency: "BDT" },
    followUpInDays: 1,
    tags: ["fashion", "meta", "local"],
    notes: ["Local clothing brand. Wants Meta Pixel + CAPI on their Laravel store."],
  },
];

async function main() {
  const email = requireEnv("ALLOWED_EMAIL");
  const reset = process.argv.includes("--reset");
  const moneyOnly = process.argv.includes("--money");

  const ownerId = await findUserId(email);
  if (!ownerId) throw new Error("Owner account not found. Run `pnpm owner:create` first.");

  const { sql, db } = connect();
  try {
    if (moneyOnly) {
      await addMoneyToExistingDemo(db, ownerId);
      return;
    }
    const [{ count } = { count: 0 }] = await db
      .select({ count: dsql<number>`count(*)::int` })
      .from(s.clients)
      .where(and(eq(s.clients.ownerId, ownerId), eq(s.clients.isDemo, true)));

    if (count > 0 && !reset) {
      throw new Error(`Demo data already exists (${count} clients). Use --reset to replace it.`);
    }

    await db.transaction(async (tx) => {
      if (reset) {
        const removed = await removeDemoData(tx, ownerId);
        console.log(`✓ Removed previous demo data (${removed.clients} clients)`);
      }

      const sources = await tx
        .select({ id: s.leadSources.id, name: s.leadSources.name })
        .from(s.leadSources)
        .where(eq(s.leadSources.ownerId, ownerId));
      const statuses = await tx
        .select({ id: s.projectStatuses.id, name: s.projectStatuses.name })
        .from(s.projectStatuses)
        .where(eq(s.projectStatuses.ownerId, ownerId));
      if (sources.length === 0 || statuses.length === 0) {
        throw new Error("Default lists missing. Run `pnpm owner:create` first.");
      }
      const sourceId = (name: string) => sources.find((x) => x.name === name)?.id ?? null;
      const statusId = (name: string) => {
        const id = statuses.find((x) => x.name === name)?.id;
        if (!id) throw new Error(`Missing status ${name}`);
        return id;
      };

      // "Today" is the Dhaka day; times are stored as UTC instants.
      const { start: todayStart } = localDayBounds(new Date());
      // Dhaka has no DST, so whole days are exactly 24 h. `hour` is Dhaka local time.
      const at = (days: number, hour = 17) =>
        new Date(todayStart.getTime() + days * 86_400_000 + hour * 3_600_000);
      const day = (days: number) => localDateKey(at(days, 12));

      /* Clients + notes */
      const clientIds: Record<string, string> = {};
      for (const c of CLIENTS) {
        const [row] = await tx
          .insert(s.clients)
          .values({
            ownerId,
            name: c.name,
            company: c.company,
            website: c.website,
            email: c.email,
            phone: c.phone,
            phoneCountry: c.phoneCountry,
            country: c.country,
            timezone: c.timezone,
            leadSourceId: sourceId(c.source),
            stage: c.stage,
            lostReason: c.lostReason ?? null,
            expectedValueMinor: c.expected?.minor ?? null,
            expectedCurrency: c.expected?.currency ?? null,
            nextFollowUpAt: c.followUpInDays === undefined ? null : at(c.followUpInDays, 10),
            tags: c.tags,
          })
          .returning({ id: s.clients.id });
        if (!row) throw new Error("Insert failed");
        clientIds[c.key] = row.id;

        if (c.notes.length) {
          await tx
            .insert(s.clientNotes)
            .values(c.notes.map((body) => ({ ownerId, clientId: row.id, body })));
        }
      }
      const cid = (key: string) => {
        const id = clientIds[key];
        if (!id) throw new Error(`Unknown client ${key}`);
        return id;
      };

      /* Projects */
      const projectRows = await tx
        .insert(s.projects)
        .values([
          {
            ownerId,
            clientId: cid("harbour"),
            title: "GTM + GA4 setup",
            serviceType: "Tracking setup",
            pricingType: "fixed" as const,
            valueMinor: 65000n,
            currency: "GBP",
            statusId: statusId("In progress"),
            paymentStatus: "unpaid" as const,
            startDate: day(-6),
            deadline: day(3),
            paymentDueDate: day(10),
            revisionsIncluded: 2,
            sourcePlatform: "Upwork",
            description: "Clean GTM container, GA4 ecommerce events, consent mode v2.",
          },
          {
            ownerId,
            clientId: cid("brightpath"),
            title: "Meta CAPI server-side (Stape)",
            serviceType: "Server-side tracking",
            pricingType: "fixed" as const,
            valueMinor: 120000n,
            currency: "USD",
            statusId: statusId("Waiting on client"),
            paymentStatus: "partially_paid" as const,
            startDate: day(-12),
            deadline: day(1),
            paymentDueDate: day(-2),
            revisionsIncluded: 3,
            sourcePlatform: "Upwork",
            description: "Stape sGTM container, Meta CAPI with lead quality events from CRM.",
          },
          {
            ownerId,
            clientId: cid("brightpath"),
            title: "Google Ads management",
            serviceType: "Ads management",
            pricingType: "retainer" as const,
            valueMinor: 80000n,
            currency: "USD",
            statusId: statusId("Not started"),
            paymentStatus: "not_applicable" as const,
            startDate: day(14),
            revisionsIncluded: 0,
            sourcePlatform: "Direct",
          },
          {
            ownerId,
            clientId: cid("vogel"),
            title: "Google Ads audit",
            serviceType: "Audit",
            pricingType: "fixed" as const,
            valueMinor: 45000n,
            currency: "EUR",
            statusId: statusId("Completed"),
            paymentStatus: "paid" as const,
            startDate: day(-30),
            deadline: day(-20),
            paymentDueDate: day(-10),
            revisionsIncluded: 1,
            sourcePlatform: "Direct",
            description: "Account audit with wasted-spend report and Shopping feed fixes.",
          },
        ])
        .returning({ id: s.projects.id, title: s.projects.title });
      const pid = (title: string) => {
        const id = projectRows.find((p) => p.title === title)?.id;
        if (!id) throw new Error(`Unknown project ${title}`);
        return id;
      };
      const gtm = pid("GTM + GA4 setup");
      const capi = pid("Meta CAPI server-side (Stape)");
      const audit = pid("Google Ads audit");

      /* Tasks: one due today (high), one overdue, personal tasks */
      const taskRows = await tx
        .insert(s.tasks)
        .values([
          {
            ownerId,
            projectId: gtm,
            title: "Audit existing GTM container",
            priority: "medium" as const,
            status: "done" as const,
            dueAt: at(-4),
            completedAt: at(-4, 14),
            sortOrder: 0,
          },
          {
            ownerId,
            projectId: gtm,
            title: "Build GA4 ecommerce data layer",
            priority: "high" as const,
            status: "doing" as const,
            dueAt: at(0),
            sortOrder: 1,
          },
          {
            ownerId,
            projectId: gtm,
            title: "Set up consent mode v2",
            priority: "medium" as const,
            status: "todo" as const,
            dueAt: at(2),
            sortOrder: 2,
          },
          {
            ownerId,
            projectId: gtm,
            title: "QA purchase event in DebugView",
            priority: "medium" as const,
            status: "todo" as const,
            dueAt: at(3),
            sortOrder: 3,
          },
          {
            ownerId,
            projectId: capi,
            title: "Get CRM webhook access from client",
            priority: "urgent" as const,
            status: "todo" as const,
            dueAt: at(-1),
            sortOrder: 0,
          },
          {
            ownerId,
            projectId: capi,
            title: "Deploy Stape sGTM container",
            priority: "high" as const,
            status: "done" as const,
            dueAt: at(-5),
            completedAt: at(-5, 15),
            sortOrder: 1,
          },
          {
            ownerId,
            projectId: capi,
            title: "Map lead quality events",
            priority: "medium" as const,
            status: "todo" as const,
            dueAt: at(1),
            sortOrder: 2,
          },
          {
            ownerId,
            projectId: audit,
            title: "Send audit report PDF",
            priority: "medium" as const,
            status: "done" as const,
            dueAt: at(-21),
            completedAt: at(-21, 11),
            sortOrder: 0,
          },
          {
            ownerId,
            projectId: null,
            title: "Send Upwork proposal to 3 new Shopify jobs",
            priority: "medium" as const,
            status: "todo" as const,
            dueAt: at(0, 12),
            sortOrder: 0,
          },
          {
            ownerId,
            projectId: null,
            title: "Weekly LinkedIn post",
            priority: "low" as const,
            status: "todo" as const,
            dueAt: at(0, 15),
            isRecurring: true,
            recurrenceRule: "FREQ=WEEKLY;BYDAY=SU",
            sortOrder: 1,
          },
        ])
        .returning({ id: s.tasks.id, title: s.tasks.title });
      const dataLayerTask = taskRows.find((t) => t.title === "Build GA4 ecommerce data layer")?.id;

      /* Checklists */
      await tx.insert(s.checklistItems).values([
        { ownerId, projectId: gtm, text: "Get GTM + GA4 admin access", done: true, sortOrder: 0 },
        {
          ownerId,
          projectId: gtm,
          text: "Confirm currency + tax settings in Shopify",
          done: true,
          sortOrder: 1,
        },
        {
          ownerId,
          projectId: gtm,
          text: "Client sign-off on event list",
          done: false,
          sortOrder: 2,
        },
        { ownerId, projectId: capi, text: "Domain verified in Meta BM", done: true, sortOrder: 0 },
        { ownerId, projectId: capi, text: "Stape custom domain live", done: false, sortOrder: 1 },
        ...(dataLayerTask
          ? [
              { ownerId, taskId: dataLayerTask, text: "view_item", done: true, sortOrder: 0 },
              { ownerId, taskId: dataLayerTask, text: "add_to_cart", done: true, sortOrder: 1 },
              { ownerId, taskId: dataLayerTask, text: "begin_checkout", done: false, sortOrder: 2 },
              { ownerId, taskId: dataLayerTask, text: "purchase", done: false, sortOrder: 3 },
            ]
          : []),
      ]);

      /* Updates, attachments */
      await tx.insert(s.projectUpdates).values([
        {
          ownerId,
          projectId: gtm,
          type: "update" as const,
          body: "Old UA tags removed, container cleaned from 64 to 22 tags.",
        },
        {
          ownerId,
          projectId: gtm,
          type: "client_feedback" as const,
          body: "Olivia: please also track newsletter sign-ups.",
        },
        {
          ownerId,
          projectId: capi,
          type: "revision_request" as const,
          body: "Marcus wants 'qualified lead' to fire only after a call is booked.",
        },
        {
          ownerId,
          projectId: audit,
          type: "update" as const,
          body: "Audit delivered. Found ~€1.1k/month wasted on broad match.",
        },
      ]);

      await tx.insert(s.attachments).values([
        {
          ownerId,
          projectId: gtm,
          label: "Tracking brief (Google Doc)",
          url: "https://docs.google.com/document/d/example-brief",
        },
        {
          ownerId,
          projectId: capi,
          label: "Upwork contract",
          url: "https://www.upwork.com/ab/contracts/example",
        },
        {
          ownerId,
          clientId: cid("vogel"),
          label: "Audit report (Drive)",
          url: "https://drive.google.com/file/d/example-audit",
        },
      ]);

      /* Activity log, in the before → after format */
      await tx.insert(s.activityLog).values([
        {
          ownerId,
          entityType: "client",
          entityId: cid("brightpath"),
          action: "stage_changed",
          field: "stage",
          before: "proposal_sent",
          after: "won",
          summary: "Brightpath Solar: Proposal sent → Won",
        },
        {
          ownerId,
          entityType: "client",
          entityId: cid("lumen"),
          action: "stage_changed",
          field: "stage",
          before: "opportunity",
          after: "lost",
          summary: "Lumen Studio B.V.: Opportunity → Lost (Budget too low)",
        },
        {
          ownerId,
          entityType: "project",
          entityId: audit,
          action: "status_changed",
          field: "status",
          before: "In progress",
          after: "Completed",
          summary: "Google Ads audit: In progress → Completed",
        },
      ]);

      await markCreatedInThisTransactionAsDemo(tx, ownerId);

      /* Money: payments, invoices, a retainer and expenses (all is_demo). */
      const money = await seedMoney({ tx, ownerId, day, cid, pid });
      console.log(
        `✓ Seeded ${money.payments} payments, ${money.invoices} invoices, ${money.retainers} retainer and expenses`,
      );

      const [check] = await tx
        .select({ n: dsql<number>`count(*)::int` })
        .from(s.tasks)
        .where(and(eq(s.tasks.ownerId, ownerId), eq(s.tasks.isDemo, true)));
      console.log(
        `✓ Seeded ${CLIENTS.length} clients, ${projectRows.length} projects, ${check?.n ?? 0} tasks`,
      );
    });
  } finally {
    await sql.end();
  }
}

/**
 * `pnpm db:seed --money`: adds demo money to the demo clients that already exist, deleting
 * nothing. For accounts seeded before Phase 2.
 */
async function addMoneyToExistingDemo(db: ReturnType<typeof connect>["db"], ownerId: string) {
  await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ n: dsql<number>`count(*)::int` })
      .from(s.payments)
      .where(and(eq(s.payments.ownerId, ownerId), eq(s.payments.isDemo, true)));
    if (existing?.n) throw new Error("Demo money already exists. Use `pnpm db:unseed` first.");
    const clients = await tx
      .select({ id: s.clients.id, email: s.clients.email })
      .from(s.clients)
      .where(and(eq(s.clients.ownerId, ownerId), eq(s.clients.isDemo, true)));
    const projects = await tx
      .select({ id: s.projects.id, title: s.projects.title })
      .from(s.projects)
      .where(and(eq(s.projects.ownerId, ownerId), eq(s.projects.isDemo, true)));
    const cid = (key: string) => {
      const email = CLIENTS.find((c) => c.key === key)?.email;
      const id = clients.find((c) => c.email === email)?.id;
      if (!id) throw new Error(`Demo client "${key}" not found. Run \`pnpm db:seed\` first.`);
      return id;
    };
    const pid = (title: string) => {
      const id = projects.find((p) => p.title === title)?.id;
      if (!id) throw new Error(`Demo project "${title}" not found.`);
      return id;
    };
    const { start } = localDayBounds(new Date());
    const day = (days: number) =>
      localDateKey(new Date(start.getTime() + days * 86_400_000 + 12 * 3_600_000));
    const money = await seedMoney({ tx, ownerId, day, cid, pid });
    console.log(
      `✓ Added ${money.payments} demo payments, ${money.invoices} invoices, ${money.retainers} retainer and expenses`,
    );
  });
}

main().catch((err: unknown) => {
  console.error("✗", err instanceof Error ? err.message : err);
  process.exit(1);
});
