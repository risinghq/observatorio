-- Evidence the harvest's machine pass adds is unreviewed until a reviewer
-- validates it. Every row before this migration came from a reviewer.
ALTER TABLE `edge_evidence` ADD `reviewed` integer DEFAULT true NOT NULL;
