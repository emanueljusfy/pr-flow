ALTER TABLE `monitored_repositories` ADD `monitor_enabled` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `monitored_repositories` ADD `care_enabled` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `monitored_repositories` ADD `review_authors` text;--> statement-breakpoint
UPDATE `monitored_repositories` SET `monitor_enabled` = 1;
