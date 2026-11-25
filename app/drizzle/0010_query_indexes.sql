CREATE INDEX `aliases_node` ON `aliases` (`node_id`);--> statement-breakpoint
CREATE INDEX `claims_document_status` ON `claims` (`document_id`,`status`);--> statement-breakpoint
CREATE INDEX `claims_status` ON `claims` (`status`);--> statement-breakpoint
CREATE INDEX `claims_subject` ON `claims` (`subject_mention_id`);--> statement-breakpoint
CREATE INDEX `claims_object` ON `claims` (`object_mention_id`);--> statement-breakpoint
CREATE INDEX `claims_edge` ON `claims` (`edge_id`);--> statement-breakpoint
CREATE INDEX `document_domains_domain` ON `document_domains` (`domain`);--> statement-breakpoint
CREATE INDEX `documents_domain` ON `documents` (`domain`);--> statement-breakpoint
CREATE INDEX `edge_evidence_document` ON `edge_evidence` (`document_id`);--> statement-breakpoint
CREATE INDEX `edges_target` ON `edges` (`target_id`);--> statement-breakpoint
CREATE INDEX `mentions_document_status` ON `mentions` (`document_id`,`status`);--> statement-breakpoint
CREATE INDEX `mentions_status` ON `mentions` (`status`);--> statement-breakpoint
CREATE INDEX `mentions_node` ON `mentions` (`node_id`);--> statement-breakpoint
CREATE INDEX `node_attributes_node` ON `node_attributes` (`node_id`);--> statement-breakpoint
CREATE INDEX `nodes_domain_name` ON `nodes` (`domain`,lower("name"));