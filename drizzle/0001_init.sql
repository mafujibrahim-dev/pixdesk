CREATE TABLE `activity_log` (
	`id` char(36) NOT NULL,
	`owner_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`deleted_at` datetime(3),
	`entity_type` varchar(40) NOT NULL,
	`entity_id` char(36) NOT NULL,
	`action` varchar(40) NOT NULL,
	`field` text,
	`before` json,
	`after` json,
	`summary` text NOT NULL,
	`source` varchar(200),
	CONSTRAINT `activity_log_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `api_keys` (
	`id` char(36) NOT NULL,
	`owner_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`deleted_at` datetime(3),
	`name` varchar(60) NOT NULL,
	`prefix` varchar(16) NOT NULL,
	`hash` char(64) NOT NULL,
	`scopes` json NOT NULL DEFAULT ('[]'),
	`expires_at` datetime(3),
	`last_used_at` datetime(3),
	`revoked_at` datetime(3),
	CONSTRAINT `api_keys_id` PRIMARY KEY(`id`),
	CONSTRAINT `api_keys_hash_idx` UNIQUE(`hash`)
);
--> statement-breakpoint
CREATE TABLE `attachments` (
	`id` char(36) NOT NULL,
	`owner_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`deleted_at` datetime(3),
	`project_id` char(36),
	`client_id` char(36),
	`label` varchar(200) NOT NULL,
	`url` varchar(1000) NOT NULL,
	CONSTRAINT `attachments_id` PRIMARY KEY(`id`),
	CONSTRAINT `attachments_one_parent` CHECK((`attachments`.`project_id` IS NOT NULL) + (`attachments`.`client_id` IS NOT NULL) = 1)
);
--> statement-breakpoint
CREATE TABLE `backups` (
	`id` char(36) NOT NULL,
	`owner_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`deleted_at` datetime(3),
	`kind` varchar(16) NOT NULL,
	`path` varchar(500) NOT NULL,
	`size_bytes` int NOT NULL,
	`row_counts` json NOT NULL,
	CONSTRAINT `backups_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `checklist_items` (
	`id` char(36) NOT NULL,
	`owner_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`deleted_at` datetime(3),
	`project_id` char(36),
	`task_id` char(36),
	`text` varchar(500) NOT NULL,
	`done` boolean NOT NULL DEFAULT false,
	`sort_order` int NOT NULL DEFAULT 0,
	CONSTRAINT `checklist_items_id` PRIMARY KEY(`id`),
	CONSTRAINT `checklist_items_one_parent` CHECK((`checklist_items`.`project_id` IS NOT NULL) + (`checklist_items`.`task_id` IS NOT NULL) = 1)
);
--> statement-breakpoint
CREATE TABLE `client_notes` (
	`id` char(36) NOT NULL,
	`owner_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`deleted_at` datetime(3),
	`client_id` char(36) NOT NULL,
	`body` text NOT NULL,
	CONSTRAINT `client_notes_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `clients` (
	`id` char(36) NOT NULL,
	`owner_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`deleted_at` datetime(3),
	`name` varchar(200) NOT NULL,
	`company` varchar(200),
	`website` varchar(500),
	`email` varchar(254),
	`phone` varchar(40),
	`phone_country` char(2),
	`country` char(2),
	`timezone` varchar(64),
	`lead_source_id` char(36),
	`stage` enum('new_lead','opportunity','proposal_sent','won','lost') NOT NULL DEFAULT 'new_lead',
	`lost_reason` text,
	`expected_value_minor` bigint,
	`expected_currency` char(3),
	`next_follow_up_at` datetime(3),
	`tags` json NOT NULL DEFAULT ('[]'),
	`sort_order` int NOT NULL DEFAULT 0,
	`won_at` datetime(3),
	`lost_at` datetime(3),
	`import_batch_id` char(36),
	`is_demo` boolean NOT NULL DEFAULT false,
	CONSTRAINT `clients_id` PRIMARY KEY(`id`),
	CONSTRAINT `clients_lost_reason_required` CHECK(`clients`.`stage` <> 'lost' OR `clients`.`lost_reason` IS NOT NULL),
	CONSTRAINT `clients_expected_value_pair` CHECK((`clients`.`expected_value_minor` IS NULL) = (`clients`.`expected_currency` IS NULL))
);
--> statement-breakpoint
CREATE TABLE `expenses` (
	`id` char(36) NOT NULL,
	`owner_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`deleted_at` datetime(3),
	`client_id` char(36),
	`project_id` char(36),
	`description` varchar(500) NOT NULL,
	`category` enum('tools','hosting','ads','subscriptions','other') NOT NULL DEFAULT 'other',
	`spent_on` date NOT NULL,
	`amount_minor` bigint NOT NULL,
	`currency` char(3) NOT NULL,
	`rate_to_bdt` decimal(20,10) NOT NULL,
	`reporting_currency` char(3) NOT NULL,
	`rate_to_reporting` decimal(20,10) NOT NULL,
	`rate_manual` boolean NOT NULL DEFAULT false,
	`amount_bdt_minor` bigint NOT NULL,
	`amount_reporting_minor` bigint NOT NULL,
	`repeats_monthly` boolean NOT NULL DEFAULT false,
	`next_on` date,
	`repeat_of_id` char(36),
	`note` text,
	`is_demo` boolean NOT NULL DEFAULT false,
	CONSTRAINT `expenses_id` PRIMARY KEY(`id`),
	CONSTRAINT `expenses_amount_positive` CHECK(`expenses`.`amount_minor` > 0),
	CONSTRAINT `expenses_repeat_next` CHECK(NOT `expenses`.`repeats_monthly` OR `expenses`.`next_on` IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE `fee_profiles` (
	`id` char(36) NOT NULL,
	`owner_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`deleted_at` datetime(3),
	`name` varchar(60) NOT NULL,
	`kind` enum('platform','withdrawal') NOT NULL,
	`percent_bp` int NOT NULL DEFAULT 0,
	`fixed_minor` bigint NOT NULL DEFAULT 0,
	`sort_order` int NOT NULL DEFAULT 0,
	`active` boolean NOT NULL DEFAULT true,
	CONSTRAINT `fee_profiles_id` PRIMARY KEY(`id`),
	CONSTRAINT `fee_profiles_owner_name_unique` UNIQUE(`owner_id`,`kind`,`name`),
	CONSTRAINT `fee_profiles_percent_range` CHECK(`fee_profiles`.`percent_bp` BETWEEN 0 AND 10000),
	CONSTRAINT `fee_profiles_fixed_nonnegative` CHECK(`fee_profiles`.`fixed_minor` >= 0)
);
--> statement-breakpoint
CREATE TABLE `fx_rates` (
	`id` char(36) NOT NULL,
	`owner_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`deleted_at` datetime(3),
	`day` date NOT NULL,
	`base` char(3) NOT NULL,
	`quote` char(3) NOT NULL,
	`rate` decimal(20,10) NOT NULL,
	`source` varchar(60) NOT NULL,
	CONSTRAINT `fx_rates_id` PRIMARY KEY(`id`),
	CONSTRAINT `fx_rates_unique` UNIQUE(`owner_id`,`day`,`base`,`quote`),
	CONSTRAINT `fx_rates_positive` CHECK(`fx_rates`.`rate` > 0)
);
--> statement-breakpoint
CREATE TABLE `import_batches` (
	`id` char(36) NOT NULL,
	`owner_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`deleted_at` datetime(3),
	`kind` varchar(16) NOT NULL,
	`file_name` varchar(200) NOT NULL,
	`imported` int NOT NULL,
	`skipped` int NOT NULL,
	`undone_at` datetime(3),
	CONSTRAINT `import_batches_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `inbound_links` (
	`id` char(36) NOT NULL,
	`owner_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`deleted_at` datetime(3),
	`purpose` varchar(16) NOT NULL,
	`name` varchar(80) NOT NULL,
	`prefix` varchar(16) NOT NULL,
	`token_hash` char(64) NOT NULL,
	`lead_source_id` char(36),
	`last_used_at` datetime(3),
	CONSTRAINT `inbound_links_id` PRIMARY KEY(`id`),
	CONSTRAINT `inbound_links_token_idx` UNIQUE(`token_hash`),
	CONSTRAINT `inbound_links_purpose` CHECK(`inbound_links`.`purpose` in ('lead', 'calendar'))
);
--> statement-breakpoint
CREATE TABLE `invoice_counters` (
	`id` char(36) NOT NULL,
	`owner_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`deleted_at` datetime(3),
	`year` smallint NOT NULL,
	`last` int NOT NULL DEFAULT 0,
	CONSTRAINT `invoice_counters_id` PRIMARY KEY(`id`),
	CONSTRAINT `invoice_counters_unique` UNIQUE(`owner_id`,`year`)
);
--> statement-breakpoint
CREATE TABLE `invoice_items` (
	`id` char(36) NOT NULL,
	`owner_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`deleted_at` datetime(3),
	`invoice_id` char(36) NOT NULL,
	`project_id` char(36),
	`description` varchar(500) NOT NULL,
	`qty_milli` int NOT NULL DEFAULT 1000,
	`unit_minor` bigint NOT NULL,
	`amount_minor` bigint NOT NULL,
	`sort_order` int NOT NULL DEFAULT 0,
	CONSTRAINT `invoice_items_id` PRIMARY KEY(`id`),
	CONSTRAINT `invoice_items_qty_positive` CHECK(`invoice_items`.`qty_milli` > 0)
);
--> statement-breakpoint
CREATE TABLE `invoices` (
	`id` char(36) NOT NULL,
	`owner_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`deleted_at` datetime(3),
	`number` varchar(40) NOT NULL,
	`client_id` char(36) NOT NULL,
	`retainer_id` char(36),
	`currency` char(3) NOT NULL,
	`status` enum('draft','sent','partially_paid','paid','void') NOT NULL DEFAULT 'draft',
	`issue_date` date NOT NULL,
	`due_date` date NOT NULL,
	`tax_label` varchar(60),
	`tax_bp` int NOT NULL DEFAULT 0,
	`subtotal_minor` bigint NOT NULL,
	`tax_minor` bigint NOT NULL,
	`total_minor` bigint NOT NULL,
	`rate_to_bdt` decimal(20,10) NOT NULL,
	`reporting_currency` char(3) NOT NULL,
	`rate_to_reporting` decimal(20,10) NOT NULL,
	`rate_manual` boolean NOT NULL DEFAULT false,
	`total_bdt_minor` bigint NOT NULL,
	`total_reporting_minor` bigint NOT NULL,
	`payment_profile_id` char(36),
	`notes` text,
	`sent_at` datetime(3),
	`is_demo` boolean NOT NULL DEFAULT false,
	CONSTRAINT `invoices_id` PRIMARY KEY(`id`),
	CONSTRAINT `invoices_owner_number_unique` UNIQUE(`owner_id`,`number`),
	CONSTRAINT `invoices_tax_range` CHECK(`invoices`.`tax_bp` BETWEEN 0 AND 10000),
	CONSTRAINT `invoices_total` CHECK(`invoices`.`total_minor` = `invoices`.`subtotal_minor` + `invoices`.`tax_minor`)
);
--> statement-breakpoint
CREATE TABLE `lead_sources` (
	`id` char(36) NOT NULL,
	`owner_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`deleted_at` datetime(3),
	`name` varchar(120) NOT NULL,
	`sort_order` int NOT NULL DEFAULT 0,
	`active` boolean NOT NULL DEFAULT true,
	CONSTRAINT `lead_sources_id` PRIMARY KEY(`id`),
	CONSTRAINT `lead_sources_owner_name_unique` UNIQUE(`owner_id`,`name`)
);
--> statement-breakpoint
CREATE TABLE `notifications` (
	`id` char(36) NOT NULL,
	`owner_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`deleted_at` datetime(3),
	`type` varchar(40) NOT NULL,
	`title` varchar(500) NOT NULL,
	`body` text,
	`link` varchar(500),
	`entity_type` varchar(40),
	`entity_id` char(36),
	`read_at` datetime(3),
	`dedupe_key` varchar(255),
	CONSTRAINT `notifications_id` PRIMARY KEY(`id`),
	CONSTRAINT `notifications_dedupe_unique` UNIQUE(`owner_id`,`dedupe_key`)
);
--> statement-breakpoint
CREATE TABLE `payment_profiles` (
	`id` char(36) NOT NULL,
	`owner_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`deleted_at` datetime(3),
	`name` varchar(60) NOT NULL,
	`instructions` text NOT NULL,
	`sort_order` int NOT NULL DEFAULT 0,
	`active` boolean NOT NULL DEFAULT true,
	CONSTRAINT `payment_profiles_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `payments` (
	`id` char(36) NOT NULL,
	`owner_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`deleted_at` datetime(3),
	`client_id` char(36) NOT NULL,
	`project_id` char(36),
	`invoice_id` char(36),
	`received_on` date NOT NULL,
	`currency` char(3) NOT NULL,
	`gross_minor` bigint NOT NULL,
	`platform_fee_minor` bigint NOT NULL DEFAULT 0,
	`withdrawal_fee_minor` bigint NOT NULL DEFAULT 0,
	`net_minor` bigint NOT NULL,
	`platform_fee_id` char(36),
	`withdrawal_fee_id` char(36),
	`rate_to_bdt` decimal(20,10) NOT NULL,
	`reporting_currency` char(3) NOT NULL,
	`rate_to_reporting` decimal(20,10) NOT NULL,
	`rate_manual` boolean NOT NULL DEFAULT false,
	`gross_bdt_minor` bigint NOT NULL,
	`net_bdt_minor` bigint NOT NULL,
	`gross_reporting_minor` bigint NOT NULL,
	`net_reporting_minor` bigint NOT NULL,
	`method` varchar(60),
	`note` text,
	`import_batch_id` char(36),
	`is_demo` boolean NOT NULL DEFAULT false,
	CONSTRAINT `payments_id` PRIMARY KEY(`id`),
	CONSTRAINT `payments_gross_positive` CHECK(`payments`.`gross_minor` > 0),
	CONSTRAINT `payments_net` CHECK(`payments`.`net_minor` = `payments`.`gross_minor` - `payments`.`platform_fee_minor` - `payments`.`withdrawal_fee_minor` AND `payments`.`net_minor` >= 0)
);
--> statement-breakpoint
CREATE TABLE `project_statuses` (
	`id` char(36) NOT NULL,
	`owner_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`deleted_at` datetime(3),
	`name` varchar(60) NOT NULL,
	`color` varchar(20) NOT NULL DEFAULT 'slate',
	`sort_order` int NOT NULL DEFAULT 0,
	`is_closed` boolean NOT NULL DEFAULT false,
	CONSTRAINT `project_statuses_id` PRIMARY KEY(`id`),
	CONSTRAINT `project_statuses_owner_name_unique` UNIQUE(`owner_id`,`name`)
);
--> statement-breakpoint
CREATE TABLE `project_templates` (
	`id` char(36) NOT NULL,
	`owner_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`deleted_at` datetime(3),
	`name` varchar(120) NOT NULL,
	`service_type` varchar(100),
	`pricing_type` enum('fixed','hourly','retainer') NOT NULL DEFAULT 'fixed',
	`value_minor` bigint,
	`currency` char(3) NOT NULL DEFAULT 'USD',
	`hourly_rate_minor` bigint,
	`revisions_included` int NOT NULL DEFAULT 0,
	`extra_revision_price_minor` bigint,
	`description` text,
	`tasks` json NOT NULL DEFAULT ('[]'),
	`checklist` json NOT NULL DEFAULT ('[]'),
	CONSTRAINT `project_templates_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `project_updates` (
	`id` char(36) NOT NULL,
	`owner_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`deleted_at` datetime(3),
	`project_id` char(36) NOT NULL,
	`body` text NOT NULL,
	`type` enum('update','client_feedback','revision_request') NOT NULL DEFAULT 'update',
	CONSTRAINT `project_updates_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `projects` (
	`id` char(36) NOT NULL,
	`owner_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`deleted_at` datetime(3),
	`client_id` char(36) NOT NULL,
	`title` varchar(200) NOT NULL,
	`service_type` varchar(100),
	`pricing_type` enum('fixed','hourly','retainer') NOT NULL DEFAULT 'fixed',
	`value_minor` bigint,
	`currency` char(3) NOT NULL DEFAULT 'USD',
	`hourly_rate_minor` bigint,
	`status_id` char(36),
	`payment_status` enum('unpaid','partially_paid','paid','not_applicable') NOT NULL DEFAULT 'unpaid',
	`start_date` date,
	`deadline` date,
	`payment_due_date` date,
	`revisions_included` int NOT NULL DEFAULT 0,
	`extra_revision_price_minor` bigint,
	`description` text,
	`source_platform` varchar(60),
	`sort_order` int NOT NULL DEFAULT 0,
	`import_batch_id` char(36),
	`is_demo` boolean NOT NULL DEFAULT false,
	CONSTRAINT `projects_id` PRIMARY KEY(`id`),
	CONSTRAINT `projects_revisions_nonnegative` CHECK(`projects`.`revisions_included` >= 0)
);
--> statement-breakpoint
CREATE TABLE `retainers` (
	`id` char(36) NOT NULL,
	`owner_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`deleted_at` datetime(3),
	`client_id` char(36) NOT NULL,
	`project_id` char(36),
	`description` varchar(500) NOT NULL,
	`amount_minor` bigint NOT NULL,
	`currency` char(3) NOT NULL,
	`day_of_month` smallint NOT NULL,
	`next_on` date NOT NULL,
	`active` boolean NOT NULL DEFAULT true,
	`payment_profile_id` char(36),
	`is_demo` boolean NOT NULL DEFAULT false,
	CONSTRAINT `retainers_id` PRIMARY KEY(`id`),
	CONSTRAINT `retainers_day_range` CHECK(`retainers`.`day_of_month` BETWEEN 1 AND 28),
	CONSTRAINT `retainers_amount_positive` CHECK(`retainers`.`amount_minor` > 0)
);
--> statement-breakpoint
CREATE TABLE `revisions` (
	`id` char(36) NOT NULL,
	`owner_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`deleted_at` datetime(3),
	`project_id` char(36) NOT NULL,
	`requested_on` date NOT NULL,
	`description` varchar(1000) NOT NULL,
	`counts_against_included` boolean NOT NULL DEFAULT true,
	`invoice_item_id` char(36),
	`is_demo` boolean NOT NULL DEFAULT false,
	CONSTRAINT `revisions_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `settings` (
	`id` char(36) NOT NULL,
	`owner_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`deleted_at` datetime(3),
	`timezone` varchar(64) NOT NULL DEFAULT 'Asia/Dhaka',
	`work_days` json NOT NULL DEFAULT ('[0,1,2,3,4]'),
	`reporting_currency` char(3) NOT NULL DEFAULT 'USD',
	`invoice_prefix` varchar(10) NOT NULL DEFAULT 'PIX',
	`business_name` varchar(120) NOT NULL DEFAULT 'PixGads',
	`business_email` varchar(254),
	`business_website` varchar(500) DEFAULT 'https://pixgads.com',
	`notifications_synced_at` datetime(3),
	`business_address` text,
	`logo_url` varchar(500),
	`tax_id` varchar(60),
	`invoice_due_days` smallint NOT NULL DEFAULT 14,
	`invoice_footer` text,
	`default_payment_profile_id` char(36),
	`work_minutes_per_day` smallint NOT NULL DEFAULT 360,
	`backup_taken_on` date,
	`templates_seeded` boolean NOT NULL DEFAULT false,
	`ticked_at` datetime(3),
	`telegram_chat_id` varchar(32),
	`telegram_link_hash` char(64),
	`telegram_link_expires` datetime(3),
	`telegram_update_id` bigint,
	`digest_time` varchar(5) NOT NULL DEFAULT '09:00',
	`digest_days` json NOT NULL DEFAULT ('[0,1,2,3,4]'),
	`digest_when_overdue` boolean NOT NULL DEFAULT true,
	`digest_sent_on` date,
	`telegram_alerts` json NOT NULL DEFAULT ('["urgent_tasks","deadlines","invoices","leads","timers","webhooks"]'),
	`telegram_quiet` boolean NOT NULL DEFAULT true,
	CONSTRAINT `settings_id` PRIMARY KEY(`id`),
	CONSTRAINT `settings_owner_unique` UNIQUE(`owner_id`)
);
--> statement-breakpoint
CREATE TABLE `tasks` (
	`id` char(36) NOT NULL,
	`owner_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`deleted_at` datetime(3),
	`project_id` char(36),
	`title` varchar(255) NOT NULL,
	`priority` enum('low','medium','high','urgent') NOT NULL DEFAULT 'medium',
	`due_at` datetime(3),
	`status` enum('todo','doing','done') NOT NULL DEFAULT 'todo',
	`sort_order` int NOT NULL DEFAULT 0,
	`is_recurring` boolean NOT NULL DEFAULT false,
	`recurrence_rule` varchar(200),
	`completed_at` datetime(3),
	`my_day_on` date,
	`is_demo` boolean NOT NULL DEFAULT false,
	CONSTRAINT `tasks_id` PRIMARY KEY(`id`),
	CONSTRAINT `tasks_recurrence_rule` CHECK(NOT `tasks`.`is_recurring` OR `tasks`.`recurrence_rule` IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE `telegram_alerts` (
	`id` char(36) NOT NULL,
	`owner_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`deleted_at` datetime(3),
	`notification_id` char(36) NOT NULL,
	`message_id` bigint,
	`held` boolean NOT NULL DEFAULT false,
	CONSTRAINT `telegram_alerts_id` PRIMARY KEY(`id`),
	CONSTRAINT `telegram_alerts_notification_unique` UNIQUE(`notification_id`)
);
--> statement-breakpoint
CREATE TABLE `telegram_pending` (
	`id` char(36) NOT NULL,
	`owner_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`deleted_at` datetime(3),
	`kind` varchar(20) NOT NULL,
	`payload` json NOT NULL,
	`expires_at` datetime(3) NOT NULL,
	`done_at` datetime(3),
	CONSTRAINT `telegram_pending_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `time_entries` (
	`id` char(36) NOT NULL,
	`owner_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`deleted_at` datetime(3),
	`project_id` char(36),
	`task_id` char(36),
	`started_at` datetime(3) NOT NULL,
	`ended_at` datetime(3),
	`seconds` int,
	`note` text,
	`billable` boolean NOT NULL DEFAULT true,
	`invoice_item_id` char(36),
	`is_demo` boolean NOT NULL DEFAULT false,
	`is_running` tinyint GENERATED ALWAYS AS ((if(ended_at is null and deleted_at is null, 1, null))) STORED,
	CONSTRAINT `time_entries_id` PRIMARY KEY(`id`),
	CONSTRAINT `time_entries_one_running` UNIQUE(`owner_id`,`is_running`),
	CONSTRAINT `time_entries_end` CHECK((`time_entries`.`ended_at` IS NULL AND `time_entries`.`seconds` IS NULL) OR (`time_entries`.`ended_at` >= `time_entries`.`started_at` AND `time_entries`.`seconds` >= 0))
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` char(36) NOT NULL,
	`email` varchar(254) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `users_id` PRIMARY KEY(`id`),
	CONSTRAINT `users_email_unique` UNIQUE(`email`)
);
--> statement-breakpoint
CREATE TABLE `vault_entries` (
	`id` char(36) NOT NULL,
	`owner_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`deleted_at` datetime(3),
	`client_id` char(36) NOT NULL,
	`platform` varchar(40) NOT NULL,
	`account_ref` varchar(200),
	`access_level` varchar(100),
	`granted_on` date,
	`revoked_on` date,
	`secret_cipher` text,
	`notes_cipher` text,
	`secret_label` varchar(100),
	`is_demo` boolean NOT NULL DEFAULT false,
	CONSTRAINT `vault_entries_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `webhook_deliveries` (
	`id` char(36) NOT NULL,
	`owner_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`deleted_at` datetime(3),
	`endpoint_id` char(36) NOT NULL,
	`event_id` char(36),
	`type` varchar(60) NOT NULL,
	`status` varchar(16) NOT NULL DEFAULT 'pending',
	`attempts` int NOT NULL DEFAULT 0,
	`next_attempt_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`last_status` int,
	`last_error` varchar(500),
	`delivered_at` datetime(3),
	CONSTRAINT `webhook_deliveries_id` PRIMARY KEY(`id`),
	CONSTRAINT `webhook_deliveries_endpoint_event_unique` UNIQUE(`endpoint_id`,`event_id`),
	CONSTRAINT `webhook_deliveries_status` CHECK(`webhook_deliveries`.`status` in ('pending', 'delivered', 'failed'))
);
--> statement-breakpoint
CREATE TABLE `webhook_endpoints` (
	`id` char(36) NOT NULL,
	`owner_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`deleted_at` datetime(3),
	`name` varchar(80) NOT NULL,
	`url` varchar(500) NOT NULL,
	`events` json NOT NULL DEFAULT ('[]'),
	`secret_cipher` text NOT NULL,
	`active` boolean NOT NULL DEFAULT true,
	`failing_since` datetime(3),
	`last_success_at` datetime(3),
	CONSTRAINT `webhook_endpoints_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `webhook_events` (
	`id` char(36) NOT NULL,
	`owner_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`deleted_at` datetime(3),
	`type` varchar(60) NOT NULL,
	`entity_type` varchar(40) NOT NULL,
	`entity_id` char(36) NOT NULL,
	`previous` json,
	`data` json,
	`dedupe_key` varchar(255),
	`fanned_out_at` datetime(3),
	`claimed_until` datetime(3),
	CONSTRAINT `webhook_events_id` PRIMARY KEY(`id`),
	CONSTRAINT `webhook_events_dedupe_unique` UNIQUE(`owner_id`,`dedupe_key`)
);
--> statement-breakpoint
ALTER TABLE `activity_log` ADD CONSTRAINT `activity_log_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `api_keys` ADD CONSTRAINT `api_keys_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `attachments` ADD CONSTRAINT `attachments_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `attachments` ADD CONSTRAINT `attachments_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `attachments` ADD CONSTRAINT `attachments_client_id_clients_id_fk` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `backups` ADD CONSTRAINT `backups_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `checklist_items` ADD CONSTRAINT `checklist_items_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `checklist_items` ADD CONSTRAINT `checklist_items_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `checklist_items` ADD CONSTRAINT `checklist_items_task_id_tasks_id_fk` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `client_notes` ADD CONSTRAINT `client_notes_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `client_notes` ADD CONSTRAINT `client_notes_client_id_clients_id_fk` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `clients` ADD CONSTRAINT `clients_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `clients` ADD CONSTRAINT `clients_lead_source_id_lead_sources_id_fk` FOREIGN KEY (`lead_source_id`) REFERENCES `lead_sources`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `expenses` ADD CONSTRAINT `expenses_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `expenses` ADD CONSTRAINT `expenses_client_id_clients_id_fk` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `expenses` ADD CONSTRAINT `expenses_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `fee_profiles` ADD CONSTRAINT `fee_profiles_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `fx_rates` ADD CONSTRAINT `fx_rates_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `import_batches` ADD CONSTRAINT `import_batches_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `inbound_links` ADD CONSTRAINT `inbound_links_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `inbound_links` ADD CONSTRAINT `inbound_links_lead_source_id_lead_sources_id_fk` FOREIGN KEY (`lead_source_id`) REFERENCES `lead_sources`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invoice_counters` ADD CONSTRAINT `invoice_counters_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invoice_items` ADD CONSTRAINT `invoice_items_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invoice_items` ADD CONSTRAINT `invoice_items_invoice_id_invoices_id_fk` FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invoice_items` ADD CONSTRAINT `invoice_items_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_client_id_clients_id_fk` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_retainer_id_retainers_id_fk` FOREIGN KEY (`retainer_id`) REFERENCES `retainers`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_payment_profile_id_payment_profiles_id_fk` FOREIGN KEY (`payment_profile_id`) REFERENCES `payment_profiles`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `lead_sources` ADD CONSTRAINT `lead_sources_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payment_profiles` ADD CONSTRAINT `payment_profiles_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payments` ADD CONSTRAINT `payments_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payments` ADD CONSTRAINT `payments_client_id_clients_id_fk` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payments` ADD CONSTRAINT `payments_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payments` ADD CONSTRAINT `payments_invoice_id_invoices_id_fk` FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payments` ADD CONSTRAINT `payments_platform_fee_id_fee_profiles_id_fk` FOREIGN KEY (`platform_fee_id`) REFERENCES `fee_profiles`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payments` ADD CONSTRAINT `payments_withdrawal_fee_id_fee_profiles_id_fk` FOREIGN KEY (`withdrawal_fee_id`) REFERENCES `fee_profiles`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `project_statuses` ADD CONSTRAINT `project_statuses_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `project_templates` ADD CONSTRAINT `project_templates_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `project_updates` ADD CONSTRAINT `project_updates_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `project_updates` ADD CONSTRAINT `project_updates_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `projects` ADD CONSTRAINT `projects_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `projects` ADD CONSTRAINT `projects_client_id_clients_id_fk` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `projects` ADD CONSTRAINT `projects_status_id_project_statuses_id_fk` FOREIGN KEY (`status_id`) REFERENCES `project_statuses`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `retainers` ADD CONSTRAINT `retainers_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `retainers` ADD CONSTRAINT `retainers_client_id_clients_id_fk` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `retainers` ADD CONSTRAINT `retainers_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `retainers` ADD CONSTRAINT `retainers_payment_profile_id_payment_profiles_id_fk` FOREIGN KEY (`payment_profile_id`) REFERENCES `payment_profiles`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `revisions` ADD CONSTRAINT `revisions_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `revisions` ADD CONSTRAINT `revisions_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `revisions` ADD CONSTRAINT `revisions_invoice_item_id_invoice_items_id_fk` FOREIGN KEY (`invoice_item_id`) REFERENCES `invoice_items`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `settings` ADD CONSTRAINT `settings_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `tasks` ADD CONSTRAINT `tasks_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `tasks` ADD CONSTRAINT `tasks_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `telegram_alerts` ADD CONSTRAINT `telegram_alerts_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `telegram_alerts` ADD CONSTRAINT `telegram_alerts_notification_id_notifications_id_fk` FOREIGN KEY (`notification_id`) REFERENCES `notifications`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `telegram_pending` ADD CONSTRAINT `telegram_pending_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `time_entries` ADD CONSTRAINT `time_entries_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `time_entries` ADD CONSTRAINT `time_entries_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `time_entries` ADD CONSTRAINT `time_entries_task_id_tasks_id_fk` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `time_entries` ADD CONSTRAINT `time_entries_invoice_item_id_invoice_items_id_fk` FOREIGN KEY (`invoice_item_id`) REFERENCES `invoice_items`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `vault_entries` ADD CONSTRAINT `vault_entries_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `vault_entries` ADD CONSTRAINT `vault_entries_client_id_clients_id_fk` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `webhook_deliveries` ADD CONSTRAINT `webhook_deliveries_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `webhook_deliveries` ADD CONSTRAINT `webhook_deliveries_endpoint_id_webhook_endpoints_id_fk` FOREIGN KEY (`endpoint_id`) REFERENCES `webhook_endpoints`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `webhook_deliveries` ADD CONSTRAINT `webhook_deliveries_event_id_webhook_events_id_fk` FOREIGN KEY (`event_id`) REFERENCES `webhook_events`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `webhook_endpoints` ADD CONSTRAINT `webhook_endpoints_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `webhook_events` ADD CONSTRAINT `webhook_events_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `activity_log_entity_idx` ON `activity_log` (`entity_type`,`entity_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `activity_log_owner_recent_idx` ON `activity_log` (`owner_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `api_keys_owner_idx` ON `api_keys` (`owner_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `backups_owner_idx` ON `backups` (`owner_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `checklist_items_project_idx` ON `checklist_items` (`project_id`);--> statement-breakpoint
CREATE INDEX `checklist_items_task_idx` ON `checklist_items` (`task_id`);--> statement-breakpoint
CREATE INDEX `client_notes_client_idx` ON `client_notes` (`client_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `clients_owner_stage_idx` ON `clients` (`owner_id`,`stage`);--> statement-breakpoint
CREATE INDEX `clients_follow_up_idx` ON `clients` (`owner_id`,`next_follow_up_at`);--> statement-breakpoint
CREATE INDEX `clients_email_idx` ON `clients` (`owner_id`,`email`);--> statement-breakpoint
CREATE INDEX `expenses_owner_spent_idx` ON `expenses` (`owner_id`,`spent_on`);--> statement-breakpoint
CREATE INDEX `expenses_client_idx` ON `expenses` (`client_id`);--> statement-breakpoint
CREATE INDEX `import_batches_owner_idx` ON `import_batches` (`owner_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `inbound_links_owner_idx` ON `inbound_links` (`owner_id`,`purpose`);--> statement-breakpoint
CREATE INDEX `invoice_items_invoice_idx` ON `invoice_items` (`invoice_id`,`sort_order`);--> statement-breakpoint
CREATE INDEX `invoices_owner_status_idx` ON `invoices` (`owner_id`,`status`,`due_date`);--> statement-breakpoint
CREATE INDEX `invoices_client_idx` ON `invoices` (`client_id`);--> statement-breakpoint
CREATE INDEX `notifications_unread_idx` ON `notifications` (`owner_id`,`read_at`,`created_at`);--> statement-breakpoint
CREATE INDEX `payments_owner_received_idx` ON `payments` (`owner_id`,`received_on`);--> statement-breakpoint
CREATE INDEX `payments_client_idx` ON `payments` (`client_id`);--> statement-breakpoint
CREATE INDEX `payments_invoice_idx` ON `payments` (`invoice_id`);--> statement-breakpoint
CREATE INDEX `project_templates_owner_idx` ON `project_templates` (`owner_id`);--> statement-breakpoint
CREATE INDEX `project_updates_project_idx` ON `project_updates` (`project_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `projects_owner_status_idx` ON `projects` (`owner_id`,`status_id`);--> statement-breakpoint
CREATE INDEX `projects_client_idx` ON `projects` (`client_id`);--> statement-breakpoint
CREATE INDEX `projects_deadline_idx` ON `projects` (`owner_id`,`deadline`);--> statement-breakpoint
CREATE INDEX `retainers_owner_next_idx` ON `retainers` (`owner_id`,`next_on`);--> statement-breakpoint
CREATE INDEX `revisions_project_idx` ON `revisions` (`project_id`,`requested_on`);--> statement-breakpoint
CREATE INDEX `tasks_owner_due_idx` ON `tasks` (`owner_id`,`due_at`);--> statement-breakpoint
CREATE INDEX `tasks_project_idx` ON `tasks` (`project_id`,`sort_order`);--> statement-breakpoint
CREATE INDEX `telegram_pending_owner_idx` ON `telegram_pending` (`owner_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `time_entries_owner_started_idx` ON `time_entries` (`owner_id`,`started_at`);--> statement-breakpoint
CREATE INDEX `time_entries_project_idx` ON `time_entries` (`project_id`);--> statement-breakpoint
CREATE INDEX `time_entries_invoice_item_idx` ON `time_entries` (`invoice_item_id`);--> statement-breakpoint
CREATE INDEX `vault_entries_client_idx` ON `vault_entries` (`client_id`);--> statement-breakpoint
CREATE INDEX `webhook_deliveries_due_idx` ON `webhook_deliveries` (`status`,`next_attempt_at`);--> statement-breakpoint
CREATE INDEX `webhook_deliveries_endpoint_idx` ON `webhook_deliveries` (`endpoint_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `webhook_endpoints_owner_idx` ON `webhook_endpoints` (`owner_id`);--> statement-breakpoint
CREATE INDEX `webhook_events_pending_idx` ON `webhook_events` (`fanned_out_at`,`created_at`);