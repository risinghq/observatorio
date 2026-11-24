CREATE TABLE `aliases` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`node_id` integer NOT NULL,
	`alias` text NOT NULL,
	FOREIGN KEY (`node_id`) REFERENCES `nodes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `aliases_alias` ON `aliases` (lower("alias"));--> statement-breakpoint
CREATE TABLE `claims` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`document_id` integer NOT NULL,
	`mention_id` integer,
	`subject` text NOT NULL,
	`predicate` text NOT NULL,
	`object` text NOT NULL,
	`status` text DEFAULT 'proposed' NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`document_id`) REFERENCES `documents`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`mention_id`) REFERENCES `mentions`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "claims_status" CHECK("claims"."status" in ('proposed','linked','confirmed','rejected'))
);
--> statement-breakpoint
CREATE TABLE `confidence_levels` (
	`domain` text NOT NULL,
	`code` text NOT NULL,
	`rank` integer NOT NULL,
	`criterion` text DEFAULT '' NOT NULL,
	`line_style` text DEFAULT 'solid' NOT NULL,
	PRIMARY KEY(`domain`, `code`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `confidence_levels_domain_rank` ON `confidence_levels` (`domain`,`rank`);--> statement-breakpoint
CREATE TABLE `documents` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`ref` text NOT NULL,
	`outlet` text,
	`published` text,
	`title` text NOT NULL,
	`summary` text,
	`domain` text NOT NULL,
	`restricted` integer DEFAULT false NOT NULL,
	`text` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `documents_ref_unique` ON `documents` (`ref`);--> statement-breakpoint
CREATE TABLE `edge_evidence` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`edge_id` integer NOT NULL,
	`document_id` integer NOT NULL,
	`confidence_domain` text NOT NULL,
	`confidence` text NOT NULL,
	`excerpt` text DEFAULT '' NOT NULL,
	FOREIGN KEY (`edge_id`) REFERENCES `edges`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`document_id`) REFERENCES `documents`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`confidence_domain`,`confidence`) REFERENCES `confidence_levels`(`domain`,`code`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `edge_evidence_edge_document` ON `edge_evidence` (`edge_id`,`document_id`);--> statement-breakpoint
CREATE TABLE `edge_types` (
	`domain` text NOT NULL,
	`code` text NOT NULL,
	`source_types` text NOT NULL,
	`target_types` text NOT NULL,
	`directed` integer DEFAULT true NOT NULL,
	`definition` text DEFAULT '' NOT NULL,
	PRIMARY KEY(`domain`, `code`)
);
--> statement-breakpoint
CREATE TABLE `edges` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`source_id` integer NOT NULL,
	`type_domain` text NOT NULL,
	`type` text NOT NULL,
	`target_id` integer NOT NULL,
	`valid_from` text,
	`valid_to` text,
	FOREIGN KEY (`source_id`) REFERENCES `nodes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`target_id`) REFERENCES `nodes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`type_domain`,`type`) REFERENCES `edge_types`(`domain`,`code`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `edges_source_type_target` ON `edges` (`source_id`,`type_domain`,`type`,`target_id`);--> statement-breakpoint
CREATE TABLE `layout` (
	`node_id` integer PRIMARY KEY NOT NULL,
	`x` real NOT NULL,
	`y` real NOT NULL,
	`community` integer,
	`degree` integer,
	`betweenness` real,
	FOREIGN KEY (`node_id`) REFERENCES `nodes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `mentions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`document_id` integer NOT NULL,
	`excerpt` text DEFAULT '' NOT NULL,
	`proposed_name` text NOT NULL,
	`node_id` integer,
	`status` text DEFAULT 'proposed' NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`document_id`) REFERENCES `documents`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`node_id`) REFERENCES `nodes`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "mentions_status" CHECK("mentions"."status" in ('proposed','linked','confirmed','rejected'))
);
--> statement-breakpoint
CREATE TABLE `node_attributes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`node_id` integer NOT NULL,
	`key` text NOT NULL,
	`value` text NOT NULL,
	`document_id` integer,
	FOREIGN KEY (`node_id`) REFERENCES `nodes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`document_id`) REFERENCES `documents`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `node_types` (
	`domain` text NOT NULL,
	`code` text NOT NULL,
	`parent` text,
	`prefix` text NOT NULL,
	`colour` text NOT NULL,
	`is_person` integer DEFAULT false NOT NULL,
	PRIMARY KEY(`domain`, `code`),
	FOREIGN KEY (`domain`,`parent`) REFERENCES `node_types`(`domain`,`code`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `nodes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`domain` text NOT NULL,
	`type` text NOT NULL,
	`departamento` text,
	`ubigeo` text,
	`notes` text,
	FOREIGN KEY (`domain`,`type`) REFERENCES `node_types`(`domain`,`code`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `review_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`actor` text NOT NULL,
	`action` text NOT NULL,
	`object_type` text NOT NULL,
	`object_id` text NOT NULL,
	`detail` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `users` (
	`email` text PRIMARY KEY NOT NULL,
	`name` text,
	`role` text DEFAULT 'reader' NOT NULL,
	CONSTRAINT "users_role" CHECK("users"."role" in ('reader','analyst','supervisor','admin'))
);
