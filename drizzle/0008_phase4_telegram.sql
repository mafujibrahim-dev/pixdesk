CREATE TABLE "telegram_alerts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid DEFAULT auth.uid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"notification_id" uuid NOT NULL,
	"message_id" bigint,
	"held" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "telegram_alerts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "telegram_pending" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid DEFAULT auth.uid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"kind" text NOT NULL,
	"payload" jsonb NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"done_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "telegram_pending" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "telegram_chat_id" text;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "telegram_link_hash" text;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "telegram_link_expires" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "telegram_update_id" bigint;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "digest_time" text DEFAULT '09:00' NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "digest_days" smallint[] DEFAULT '{0,1,2,3,4}'::smallint[] NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "digest_when_overdue" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "digest_sent_on" date;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "telegram_alerts" text[] DEFAULT '{urgent_tasks,deadlines,invoices,leads,timers,webhooks}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "telegram_quiet" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "telegram_alerts" ADD CONSTRAINT "telegram_alerts_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "telegram_alerts" ADD CONSTRAINT "telegram_alerts_notification_id_notifications_id_fk" FOREIGN KEY ("notification_id") REFERENCES "public"."notifications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "telegram_pending" ADD CONSTRAINT "telegram_pending_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "telegram_alerts_notification_unique" ON "telegram_alerts" USING btree ("notification_id");--> statement-breakpoint
CREATE INDEX "telegram_pending_owner_idx" ON "telegram_pending" USING btree ("owner_id","created_at");--> statement-breakpoint
CREATE POLICY "telegram_alerts_owner_all" ON "telegram_alerts" AS PERMISSIVE FOR ALL TO "authenticated" USING (owner_id = (select auth.uid())) WITH CHECK (owner_id = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "telegram_pending_owner_all" ON "telegram_pending" AS PERMISSIVE FOR ALL TO "authenticated" USING (owner_id = (select auth.uid())) WITH CHECK (owner_id = (select auth.uid()));--> statement-breakpoint
-- Same lock-out as 0001 (default privileges already cover new tables; this is belt and braces).
REVOKE ALL ON "telegram_alerts", "telegram_pending" FROM anon;