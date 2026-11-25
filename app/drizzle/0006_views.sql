CREATE TABLE `views` (
	`domain` text NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`series` text,
	`position` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`domain`, `code`)
);
