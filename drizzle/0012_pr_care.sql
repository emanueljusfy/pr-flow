CREATE TABLE `pr_care_config` (
	`id` text PRIMARY KEY DEFAULT 'default' NOT NULL,
	`enabled` integer DEFAULT false NOT NULL,
	`interval_minutes` integer DEFAULT 5 NOT NULL,
	`agent_id` text DEFAULT 'kiro' NOT NULL,
	`model` text DEFAULT 'claude-sonnet-5-5' NOT NULL,
	`global_state` text DEFAULT '{}' NOT NULL,
	`legacy_imported_at` integer,
	`next_run_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `pr_care_prs` (
	`key` text PRIMARY KEY NOT NULL,
	`state` text DEFAULT '{}' NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `pr_care_rounds` (
	`id` text PRIMARY KEY NOT NULL,
	`trigger` text NOT NULL,
	`status` text NOT NULL,
	`summary` text DEFAULT '' NOT NULL,
	`log` text DEFAULT '' NOT NULL,
	`started_at` integer NOT NULL,
	`finished_at` integer
);
