ALTER TABLE `edge_types` ADD `has_period` integer DEFAULT false NOT NULL;--> statement-breakpoint
CREATE TABLE `document_exclusions` (
	`ref` text PRIMARY KEY NOT NULL,
	`deleted_by` text NOT NULL,
	`deleted_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `__new_claims` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`document_id` integer NOT NULL,
	`subject_mention_id` integer NOT NULL,
	`object_mention_id` integer NOT NULL,
	`type_domain` text NOT NULL,
	`type` text NOT NULL,
	`confidence` text NOT NULL,
	`excerpt` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'proposed' NOT NULL,
	`edge_id` integer,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`document_id`) REFERENCES `documents`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`subject_mention_id`) REFERENCES `mentions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`object_mention_id`) REFERENCES `mentions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`type_domain`,`type`) REFERENCES `edge_types`(`domain`,`code`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`edge_id`) REFERENCES `edges`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "claims_status" CHECK("status" in ('proposed','linked','confirmed','rejected'))
);
--> statement-breakpoint
DROP TABLE `claims`;--> statement-breakpoint
ALTER TABLE `__new_claims` RENAME TO `claims`;--> statement-breakpoint
CREATE TABLE `__new_edge_evidence` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`edge_id` integer NOT NULL,
	`document_id` integer,
	`confidence_domain` text NOT NULL,
	`confidence` text NOT NULL,
	`excerpt` text DEFAULT '' NOT NULL,
	FOREIGN KEY (`edge_id`) REFERENCES `edges`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`document_id`) REFERENCES `documents`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`confidence_domain`, `confidence`) REFERENCES `confidence_levels`(`domain`, `code`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_edge_evidence` SELECT `id`, `edge_id`, `document_id`, `confidence_domain`, `confidence`, `excerpt` FROM `edge_evidence`;--> statement-breakpoint
DROP TABLE `edge_evidence`;--> statement-breakpoint
ALTER TABLE `__new_edge_evidence` RENAME TO `edge_evidence`;--> statement-breakpoint
CREATE UNIQUE INDEX `edge_evidence_edge_document` ON `edge_evidence` (`edge_id`,`document_id`);