CREATE TYPE "public"."expense_category" AS ENUM('tools', 'hosting', 'ads', 'subscriptions', 'other');--> statement-breakpoint
CREATE TYPE "public"."fee_kind" AS ENUM('platform', 'withdrawal');--> statement-breakpoint
CREATE TYPE "public"."invoice_status" AS ENUM('draft', 'sent', 'partially_paid', 'paid', 'void');--> statement-breakpoint
CREATE TABLE "expenses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid DEFAULT auth.uid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"client_id" uuid,
	"project_id" uuid,
	"description" text NOT NULL,
	"category" "expense_category" DEFAULT 'other' NOT NULL,
	"spent_on" date NOT NULL,
	"amount_minor" bigint NOT NULL,
	"currency" char(3) NOT NULL,
	"rate_to_bdt" numeric(20, 10) NOT NULL,
	"reporting_currency" char(3) NOT NULL,
	"rate_to_reporting" numeric(20, 10) NOT NULL,
	"rate_manual" boolean DEFAULT false NOT NULL,
	"amount_bdt_minor" bigint NOT NULL,
	"amount_reporting_minor" bigint NOT NULL,
	"repeats_monthly" boolean DEFAULT false NOT NULL,
	"next_on" date,
	"repeat_of_id" uuid,
	"note" text,
	"is_demo" boolean DEFAULT false NOT NULL,
	CONSTRAINT "expenses_amount_positive" CHECK ("expenses"."amount_minor" > 0),
	CONSTRAINT "expenses_repeat_next" CHECK (NOT "expenses"."repeats_monthly" OR "expenses"."next_on" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "expenses" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "fee_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid DEFAULT auth.uid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"name" text NOT NULL,
	"kind" "fee_kind" NOT NULL,
	"percent_bp" integer DEFAULT 0 NOT NULL,
	"fixed_minor" bigint DEFAULT 0 NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "fee_profiles_percent_range" CHECK ("fee_profiles"."percent_bp" BETWEEN 0 AND 10000),
	CONSTRAINT "fee_profiles_fixed_nonnegative" CHECK ("fee_profiles"."fixed_minor" >= 0)
);
--> statement-breakpoint
ALTER TABLE "fee_profiles" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "fx_rates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid DEFAULT auth.uid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"day" date NOT NULL,
	"base" char(3) NOT NULL,
	"quote" char(3) NOT NULL,
	"rate" numeric(20, 10) NOT NULL,
	"source" text NOT NULL,
	CONSTRAINT "fx_rates_positive" CHECK ("fx_rates"."rate" > 0)
);
--> statement-breakpoint
ALTER TABLE "fx_rates" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "invoice_counters" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid DEFAULT auth.uid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"year" smallint NOT NULL,
	"last" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "invoice_counters" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "invoice_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid DEFAULT auth.uid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"invoice_id" uuid NOT NULL,
	"project_id" uuid,
	"description" text NOT NULL,
	"qty_milli" integer DEFAULT 1000 NOT NULL,
	"unit_minor" bigint NOT NULL,
	"amount_minor" bigint NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "invoice_items_qty_positive" CHECK ("invoice_items"."qty_milli" > 0)
);
--> statement-breakpoint
ALTER TABLE "invoice_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "invoices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid DEFAULT auth.uid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"number" text NOT NULL,
	"client_id" uuid NOT NULL,
	"retainer_id" uuid,
	"currency" char(3) NOT NULL,
	"status" "invoice_status" DEFAULT 'draft' NOT NULL,
	"issue_date" date NOT NULL,
	"due_date" date NOT NULL,
	"tax_label" text,
	"tax_bp" integer DEFAULT 0 NOT NULL,
	"subtotal_minor" bigint NOT NULL,
	"tax_minor" bigint NOT NULL,
	"total_minor" bigint NOT NULL,
	"rate_to_bdt" numeric(20, 10) NOT NULL,
	"reporting_currency" char(3) NOT NULL,
	"rate_to_reporting" numeric(20, 10) NOT NULL,
	"rate_manual" boolean DEFAULT false NOT NULL,
	"total_bdt_minor" bigint NOT NULL,
	"total_reporting_minor" bigint NOT NULL,
	"payment_profile_id" uuid,
	"notes" text,
	"sent_at" timestamp with time zone,
	"is_demo" boolean DEFAULT false NOT NULL,
	CONSTRAINT "invoices_tax_range" CHECK ("invoices"."tax_bp" BETWEEN 0 AND 10000),
	CONSTRAINT "invoices_total" CHECK ("invoices"."total_minor" = "invoices"."subtotal_minor" + "invoices"."tax_minor")
);
--> statement-breakpoint
ALTER TABLE "invoices" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "payment_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid DEFAULT auth.uid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"name" text NOT NULL,
	"instructions" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
ALTER TABLE "payment_profiles" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid DEFAULT auth.uid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"client_id" uuid NOT NULL,
	"project_id" uuid,
	"invoice_id" uuid,
	"received_on" date NOT NULL,
	"currency" char(3) NOT NULL,
	"gross_minor" bigint NOT NULL,
	"platform_fee_minor" bigint DEFAULT 0 NOT NULL,
	"withdrawal_fee_minor" bigint DEFAULT 0 NOT NULL,
	"net_minor" bigint NOT NULL,
	"platform_fee_id" uuid,
	"withdrawal_fee_id" uuid,
	"rate_to_bdt" numeric(20, 10) NOT NULL,
	"reporting_currency" char(3) NOT NULL,
	"rate_to_reporting" numeric(20, 10) NOT NULL,
	"rate_manual" boolean DEFAULT false NOT NULL,
	"gross_bdt_minor" bigint NOT NULL,
	"net_bdt_minor" bigint NOT NULL,
	"gross_reporting_minor" bigint NOT NULL,
	"net_reporting_minor" bigint NOT NULL,
	"method" text,
	"note" text,
	"is_demo" boolean DEFAULT false NOT NULL,
	CONSTRAINT "payments_gross_positive" CHECK ("payments"."gross_minor" > 0),
	CONSTRAINT "payments_net" CHECK ("payments"."net_minor" = "payments"."gross_minor" - "payments"."platform_fee_minor" - "payments"."withdrawal_fee_minor" AND "payments"."net_minor" >= 0)
);
--> statement-breakpoint
ALTER TABLE "payments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "retainers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid DEFAULT auth.uid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"client_id" uuid NOT NULL,
	"project_id" uuid,
	"description" text NOT NULL,
	"amount_minor" bigint NOT NULL,
	"currency" char(3) NOT NULL,
	"day_of_month" smallint NOT NULL,
	"next_on" date NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"payment_profile_id" uuid,
	"is_demo" boolean DEFAULT false NOT NULL,
	CONSTRAINT "retainers_day_range" CHECK ("retainers"."day_of_month" BETWEEN 1 AND 28),
	CONSTRAINT "retainers_amount_positive" CHECK ("retainers"."amount_minor" > 0)
);
--> statement-breakpoint
ALTER TABLE "retainers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "won_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "lost_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "business_address" text;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "logo_url" text;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "tax_id" text;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "invoice_due_days" smallint DEFAULT 14 NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "invoice_footer" text;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "default_payment_profile_id" uuid;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_profiles" ADD CONSTRAINT "fee_profiles_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fx_rates" ADD CONSTRAINT "fx_rates_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_counters" ADD CONSTRAINT "invoice_counters_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_retainer_id_retainers_id_fk" FOREIGN KEY ("retainer_id") REFERENCES "public"."retainers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_payment_profile_id_payment_profiles_id_fk" FOREIGN KEY ("payment_profile_id") REFERENCES "public"."payment_profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_profiles" ADD CONSTRAINT "payment_profiles_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_platform_fee_id_fee_profiles_id_fk" FOREIGN KEY ("platform_fee_id") REFERENCES "public"."fee_profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_withdrawal_fee_id_fee_profiles_id_fk" FOREIGN KEY ("withdrawal_fee_id") REFERENCES "public"."fee_profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "retainers" ADD CONSTRAINT "retainers_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "retainers" ADD CONSTRAINT "retainers_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "retainers" ADD CONSTRAINT "retainers_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "retainers" ADD CONSTRAINT "retainers_payment_profile_id_payment_profiles_id_fk" FOREIGN KEY ("payment_profile_id") REFERENCES "public"."payment_profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "expenses_owner_spent_idx" ON "expenses" USING btree ("owner_id","spent_on");--> statement-breakpoint
CREATE INDEX "expenses_client_idx" ON "expenses" USING btree ("client_id");--> statement-breakpoint
CREATE UNIQUE INDEX "fee_profiles_owner_name_unique" ON "fee_profiles" USING btree ("owner_id","kind",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "fx_rates_unique" ON "fx_rates" USING btree ("owner_id","day","base","quote");--> statement-breakpoint
CREATE UNIQUE INDEX "invoice_counters_unique" ON "invoice_counters" USING btree ("owner_id","year");--> statement-breakpoint
CREATE INDEX "invoice_items_invoice_idx" ON "invoice_items" USING btree ("invoice_id","sort_order");--> statement-breakpoint
CREATE UNIQUE INDEX "invoices_owner_number_unique" ON "invoices" USING btree ("owner_id","number");--> statement-breakpoint
CREATE INDEX "invoices_owner_status_idx" ON "invoices" USING btree ("owner_id","status","due_date");--> statement-breakpoint
CREATE INDEX "invoices_client_idx" ON "invoices" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "payments_owner_received_idx" ON "payments" USING btree ("owner_id","received_on");--> statement-breakpoint
CREATE INDEX "payments_client_idx" ON "payments" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "payments_invoice_idx" ON "payments" USING btree ("invoice_id");--> statement-breakpoint
CREATE INDEX "retainers_owner_next_idx" ON "retainers" USING btree ("owner_id","next_on");--> statement-breakpoint
CREATE POLICY "expenses_owner_all" ON "expenses" AS PERMISSIVE FOR ALL TO "authenticated" USING (owner_id = (select auth.uid())) WITH CHECK (owner_id = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "fee_profiles_owner_all" ON "fee_profiles" AS PERMISSIVE FOR ALL TO "authenticated" USING (owner_id = (select auth.uid())) WITH CHECK (owner_id = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "fx_rates_owner_all" ON "fx_rates" AS PERMISSIVE FOR ALL TO "authenticated" USING (owner_id = (select auth.uid())) WITH CHECK (owner_id = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "invoice_counters_owner_all" ON "invoice_counters" AS PERMISSIVE FOR ALL TO "authenticated" USING (owner_id = (select auth.uid())) WITH CHECK (owner_id = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "invoice_items_owner_all" ON "invoice_items" AS PERMISSIVE FOR ALL TO "authenticated" USING (owner_id = (select auth.uid())) WITH CHECK (owner_id = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "invoices_owner_all" ON "invoices" AS PERMISSIVE FOR ALL TO "authenticated" USING (owner_id = (select auth.uid())) WITH CHECK (owner_id = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "payment_profiles_owner_all" ON "payment_profiles" AS PERMISSIVE FOR ALL TO "authenticated" USING (owner_id = (select auth.uid())) WITH CHECK (owner_id = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "payments_owner_all" ON "payments" AS PERMISSIVE FOR ALL TO "authenticated" USING (owner_id = (select auth.uid())) WITH CHECK (owner_id = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "retainers_owner_all" ON "retainers" AS PERMISSIVE FOR ALL TO "authenticated" USING (owner_id = (select auth.uid())) WITH CHECK (owner_id = (select auth.uid()));--> statement-breakpoint
-- Hand-written: record when a client moves to Won / Lost, whichever screen moved it.
CREATE OR REPLACE FUNCTION public.clients_stage_dates() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.stage = 'won' AND (TG_OP = 'INSERT' OR OLD.stage IS DISTINCT FROM 'won') THEN
    NEW.won_at := COALESCE(NEW.won_at, now());
  END IF;
  IF NEW.stage = 'lost' AND (TG_OP = 'INSERT' OR OLD.stage IS DISTINCT FROM 'lost') THEN
    NEW.lost_at := COALESCE(NEW.lost_at, now());
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.stage <> 'won' AND OLD.stage = 'won' THEN NEW.won_at := NULL; END IF;
  IF TG_OP = 'UPDATE' AND NEW.stage <> 'lost' AND OLD.stage = 'lost' THEN NEW.lost_at := NULL; END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.clients_stage_dates() FROM PUBLIC, anon, authenticated;--> statement-breakpoint
DROP TRIGGER IF EXISTS clients_stage_dates ON public.clients;--> statement-breakpoint
CREATE TRIGGER clients_stage_dates BEFORE INSERT OR UPDATE OF stage ON public.clients
  FOR EACH ROW EXECUTE FUNCTION public.clients_stage_dates();--> statement-breakpoint
-- Back-fill from the activity log (last move into the stage), else the client's creation date.
UPDATE public.clients c SET won_at = COALESCE(
  (SELECT max(a.created_at) FROM public.activity_log a
    WHERE a.entity_type = 'client' AND a.entity_id = c.id AND a.action = 'stage_changed'
      AND a.after = '"won"'::jsonb), c.created_at)
WHERE c.stage = 'won' AND c.won_at IS NULL;--> statement-breakpoint
UPDATE public.clients c SET lost_at = COALESCE(
  (SELECT max(a.created_at) FROM public.activity_log a
    WHERE a.entity_type = 'client' AND a.entity_id = c.id AND a.action = 'stage_changed'
      AND a.after = '"lost"'::jsonb), c.created_at)
WHERE c.stage = 'lost' AND c.lost_at IS NULL;--> statement-breakpoint
-- Same lock-out as 0001 (default privileges already cover new tables; this is belt and braces).
REVOKE ALL ON public.fx_rates, public.fee_profiles, public.payment_profiles, public.retainers,
  public.invoice_counters, public.invoices, public.invoice_items, public.payments, public.expenses
  FROM anon;
