-- Node types become one vocabulary keyed by code, and nodes lose their domain.
-- Nodes that shared a type and a name across domains merge into the one with
-- the lowest id; their edges, evidence, aliases and mentions follow it.
--
-- Hand-written: on D1, DROP TABLE nodes deletes the rows of every ON DELETE
-- CASCADE child even with foreign keys deferred, so those children are copied
-- out first and restored, remapped, after the rebuild. They are emptied
-- explicitly so the result does not depend on the foreign_keys pragma. The old node_types key
-- is (domain, code), so the new table names itself as the parent (the rename
-- rewrites the reference) and gets its parents after the rename.
PRAGMA defer_foreign_keys = on;
--> statement-breakpoint
CREATE TABLE `__old_node_types` AS SELECT * FROM `node_types`;
--> statement-breakpoint
CREATE TABLE `__new_node_types` (
	`code` text PRIMARY KEY NOT NULL,
	`parent` text,
	`prefix` text NOT NULL,
	`colour` text NOT NULL,
	`is_person` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`parent`) REFERENCES `__new_node_types`(`code`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_node_types` (`code`, `prefix`, `colour`, `is_person`)
SELECT `code`, min(`prefix`), min(`colour`), max(`is_person`)
FROM `__old_node_types` GROUP BY `code`;
--> statement-breakpoint
CREATE TABLE `__node_map` AS
SELECT `id` AS `old_id`,
	min(`id`) OVER (PARTITION BY `type`, lower(trim(`name`))) AS `new_id`
FROM `nodes`;
--> statement-breakpoint
CREATE TABLE `__old_nodes` AS SELECT * FROM `nodes`;
--> statement-breakpoint
CREATE TABLE `__aliases` AS SELECT * FROM `aliases`;
--> statement-breakpoint
CREATE TABLE `__node_attributes` AS SELECT * FROM `node_attributes`;
--> statement-breakpoint
CREATE TABLE `__edges` AS SELECT * FROM `edges`;
--> statement-breakpoint
CREATE TABLE `__edge_evidence` AS SELECT * FROM `edge_evidence`;
--> statement-breakpoint
CREATE TABLE `__layout` AS SELECT * FROM `layout`;
--> statement-breakpoint
DELETE FROM `edge_evidence`;
--> statement-breakpoint
DELETE FROM `edges`;
--> statement-breakpoint
DELETE FROM `aliases`;
--> statement-breakpoint
DELETE FROM `node_attributes`;
--> statement-breakpoint
DELETE FROM `layout`;
--> statement-breakpoint
DROP TABLE `nodes`;
--> statement-breakpoint
DROP TABLE `node_types`;
--> statement-breakpoint
ALTER TABLE `__new_node_types` RENAME TO `node_types`;
--> statement-breakpoint
UPDATE `node_types` SET `parent` = (
	SELECT max(o.`parent`) FROM `__old_node_types` o WHERE o.`code` = `node_types`.`code`
);
--> statement-breakpoint
CREATE TABLE `domain_node_types` (
	`domain` text NOT NULL,
	`code` text NOT NULL,
	PRIMARY KEY(`domain`, `code`),
	FOREIGN KEY (`code`) REFERENCES `node_types`(`code`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `domain_node_types` (`domain`, `code`)
SELECT `domain`, `code` FROM `__old_node_types`;
--> statement-breakpoint
CREATE TABLE `nodes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`departamento` text,
	`ubigeo` text,
	`notes` text,
	FOREIGN KEY (`type`) REFERENCES `node_types`(`code`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `nodes` (`id`, `name`, `type`, `departamento`, `ubigeo`, `notes`)
SELECT c.`id`, c.`name`, c.`type`,
	coalesce(c.`departamento`, (SELECT max(o.`departamento`) FROM `__old_nodes` o JOIN `__node_map` m ON m.`old_id` = o.`id` WHERE m.`new_id` = c.`id`)),
	coalesce(c.`ubigeo`, (SELECT max(o.`ubigeo`) FROM `__old_nodes` o JOIN `__node_map` m ON m.`old_id` = o.`id` WHERE m.`new_id` = c.`id`)),
	coalesce(c.`notes`, (SELECT max(o.`notes`) FROM `__old_nodes` o JOIN `__node_map` m ON m.`old_id` = o.`id` WHERE m.`new_id` = c.`id`))
FROM `__old_nodes` c JOIN `__node_map` k ON k.`old_id` = c.`id`
WHERE k.`new_id` = c.`id`;
--> statement-breakpoint
CREATE INDEX `nodes_name` ON `nodes` (lower("name"));
--> statement-breakpoint
CREATE TABLE `__edge_map` AS
SELECT e.`id` AS `old_id`, s.`new_id` AS `source_id`, e.`type_domain`, e.`type`,
	t.`new_id` AS `target_id`, e.`valid_from`, e.`valid_to`,
	CASE WHEN s.`new_id` = t.`new_id` AND e.`source_id` <> e.`target_id` THEN NULL
	ELSE min(e.`id`) OVER (PARTITION BY s.`new_id`, e.`type_domain`, e.`type`, t.`new_id`)
	END AS `new_id`
FROM `__edges` e
JOIN `__node_map` s ON s.`old_id` = e.`source_id`
JOIN `__node_map` t ON t.`old_id` = e.`target_id`;
--> statement-breakpoint
INSERT INTO `edges` (`id`, `source_id`, `type_domain`, `type`, `target_id`, `valid_from`, `valid_to`)
SELECT `old_id`, `source_id`, `type_domain`, `type`, `target_id`, `valid_from`, `valid_to`
FROM `__edge_map` WHERE `new_id` = `old_id`;
--> statement-breakpoint
INSERT INTO `edge_evidence` (`id`, `edge_id`, `document_id`, `confidence_domain`, `confidence`, `excerpt`, `reviewed`)
SELECT `id`, `edge_id`, `document_id`, `confidence_domain`, `confidence`, `excerpt`, `reviewed`
FROM (
	SELECT ev.*, m.`new_id` AS `edge_id`,
		row_number() OVER (
			PARTITION BY m.`new_id`, coalesce(ev.`document_id`, -ev.`id`)
			ORDER BY ev.`reviewed` DESC, ev.`id`
		) AS `rank`
	FROM (SELECT `id`, `edge_id` AS `old_edge`, `document_id`, `confidence_domain`, `confidence`, `excerpt`, `reviewed` FROM `__edge_evidence`) ev
	JOIN `__edge_map` m ON m.`old_id` = ev.`old_edge`
	WHERE m.`new_id` IS NOT NULL
)
WHERE `rank` = 1;
--> statement-breakpoint
UPDATE `claims` SET `edge_id` = (
	SELECT m.`new_id` FROM `__edge_map` m WHERE m.`old_id` = `claims`.`edge_id`
) WHERE `edge_id` IS NOT NULL;
--> statement-breakpoint
INSERT INTO `aliases` (`id`, `node_id`, `alias`)
SELECT a.`id`, m.`new_id`, a.`alias`
FROM `__aliases` a JOIN `__node_map` m ON m.`old_id` = a.`node_id`;
--> statement-breakpoint
INSERT INTO `node_attributes` (`id`, `node_id`, `key`, `value`, `document_id`)
SELECT a.`id`, m.`new_id`, a.`key`, a.`value`, a.`document_id`
FROM `__node_attributes` a JOIN `__node_map` m ON m.`old_id` = a.`node_id`;
--> statement-breakpoint
INSERT INTO `layout` (`node_id`, `x`, `y`, `community`, `degree`, `betweenness`)
SELECT l.`node_id`, l.`x`, l.`y`, l.`community`, l.`degree`, l.`betweenness`
FROM `__layout` l JOIN `__node_map` m ON m.`old_id` = l.`node_id`
WHERE m.`new_id` = m.`old_id`;
--> statement-breakpoint
UPDATE `mentions` SET `node_id` = (
	SELECT m.`new_id` FROM `__node_map` m WHERE m.`old_id` = `mentions`.`node_id`
) WHERE `node_id` IS NOT NULL;
--> statement-breakpoint
DROP TABLE `__old_node_types`;
--> statement-breakpoint
DROP TABLE `__node_map`;
--> statement-breakpoint
DROP TABLE `__old_nodes`;
--> statement-breakpoint
DROP TABLE `__aliases`;
--> statement-breakpoint
DROP TABLE `__node_attributes`;
--> statement-breakpoint
DROP TABLE `__edges`;
--> statement-breakpoint
DROP TABLE `__edge_evidence`;
--> statement-breakpoint
DROP TABLE `__edge_map`;
--> statement-breakpoint
DROP TABLE `__layout`;
