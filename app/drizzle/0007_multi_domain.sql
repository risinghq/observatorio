CREATE TABLE `document_domains` (`document_id` integer NOT NULL REFERENCES `documents`(`id`) ON DELETE CASCADE, `domain` text NOT NULL, PRIMARY KEY (`document_id`, `domain`));
--> statement-breakpoint
INSERT INTO `document_domains` (`document_id`, `domain`) SELECT `id`, `domain` FROM `documents`;
--> statement-breakpoint
ALTER TABLE `mentions` ADD COLUMN `domain` text;
--> statement-breakpoint
UPDATE `mentions` SET `domain` = (SELECT `domain` FROM `documents` WHERE `documents`.`id` = `mentions`.`document_id`);
--> statement-breakpoint
CREATE TABLE `harvest_outcomes` (`ref` text NOT NULL, `domain` text NOT NULL, `status` text NOT NULL, PRIMARY KEY (`ref`, `domain`));
--> statement-breakpoint
INSERT INTO `harvest_outcomes` (`ref`, `domain`, `status`) SELECT `ref`, `domain`, 'stored' FROM `documents` WHERE `ref` LIKE 'http%';
--> statement-breakpoint
INSERT OR IGNORE INTO `harvest_outcomes` (`ref`, `domain`, `status`) SELECT `ref`, substr(`reason`, 5), 'skipped' FROM `harvest_skips` WHERE `reason` LIKE 'off %';
