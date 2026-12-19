CREATE TABLE "import_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid DEFAULT auth.uid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"kind" text NOT NULL,
	"file_name" text NOT NULL,
	"imported" integer NOT NULL,
	"skipped" integer NOT NULL,
	"undone_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "import_batches" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "import_batch_id" uuid;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "import_batch_id" uuid;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "import_batch_id" uuid;--> statement-breakpoint
ALTER TABLE "import_batches" ADD CONSTRAINT "import_batches_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "import_batches_owner_idx" ON "import_batches" USING btree ("owner_id","created_at");--> statement-breakpoint
CREATE POLICY "import_batches_owner_all" ON "import_batches" AS PERMISSIVE FOR ALL TO "authenticated" USING (owner_id = (select auth.uid())) WITH CHECK (owner_id = (select auth.uid()));--> statement-breakpoint
-- Same lock-out as 0001 (default privileges already cover new tables; this is belt and braces).
REVOKE ALL ON "import_batches" FROM anon;