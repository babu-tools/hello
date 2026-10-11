ALTER TABLE `order_lines` ADD `last_closed_action` text;--> statement-breakpoint
ALTER TABLE `order_lines` ADD `last_closed_units` integer DEFAULT 0 NOT NULL;
