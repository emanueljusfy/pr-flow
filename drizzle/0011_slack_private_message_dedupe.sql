CREATE TABLE `slack_private_message_dedupe` (
	`dedupe_key` text PRIMARY KEY NOT NULL,
	`channel` text NOT NULL,
	`ts` text NOT NULL,
	`permalink` text,
	`created_at` integer NOT NULL
);
