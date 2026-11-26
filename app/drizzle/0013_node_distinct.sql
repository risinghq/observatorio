CREATE TABLE `node_distinct` (
	`a_id` integer NOT NULL,
	`b_id` integer NOT NULL,
	PRIMARY KEY(`a_id`, `b_id`),
	FOREIGN KEY (`a_id`) REFERENCES `nodes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`b_id`) REFERENCES `nodes`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "node_distinct_order" CHECK("node_distinct"."a_id" < "node_distinct"."b_id")
);
