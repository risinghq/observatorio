CREATE TABLE `harvest_skips` (
	`ref` text PRIMARY KEY NOT NULL,
	`reason` text NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
ALTER TABLE `mentions` ADD `proposed_type` text;