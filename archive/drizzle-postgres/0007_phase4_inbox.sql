CREATE TABLE "inbound_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid DEFAULT auth.uid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"purpose" text NOT NULL,
	"name" text NOT NULL,
	"prefix" text NOT NULL,
	"token_hash" text NOT NULL,
	"lead_source_id" uuid,
	"last_used_at" timestamp with time zone,
	CONSTRAINT "inbound_links_purpose" CHECK ("inbound_links"."purpose" in ('lead', 'calendar'))
);
--> statement-breakpoint
ALTER TABLE "inbound_links" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "inbound_links" ADD CONSTRAINT "inbound_links_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbound_links" ADD CONSTRAINT "inbound_links_lead_source_id_lead_sources_id_fk" FOREIGN KEY ("lead_source_id") REFERENCES "public"."lead_sources"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "inbound_links_token_idx" ON "inbound_links" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "inbound_links_owner_idx" ON "inbound_links" USING btree ("owner_id","purpose");--> statement-breakpoint
CREATE POLICY "inbound_links_owner_all" ON "inbound_links" AS PERMISSIVE FOR ALL TO "authenticated" USING (owner_id = (select auth.uid())) WITH CHECK (owner_id = (select auth.uid()));--> statement-breakpoint
-- Same lock-out as 0001 (default privileges already cover new tables; this is belt and braces).
REVOKE ALL ON "inbound_links" FROM anon;