CREATE TABLE `pr_care_cards` (
	`id` text PRIMARY KEY NOT NULL,
	`pr_key` text NOT NULL,
	`decision_id` text NOT NULL,
	`jira_key` text NOT NULL,
	`summary` text NOT NULL,
	`created_at` integer NOT NULL,
	`reported_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `pr_care_cards_pr_decision_idx` ON `pr_care_cards` (`pr_key`,`decision_id`);
