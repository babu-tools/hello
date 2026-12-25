CREATE TABLE `inventory_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`request_id` text NOT NULL,
	`item_id` integer NOT NULL,
	`item_name` text NOT NULL,
	`units_per_case` integer NOT NULL,
	`unit_name` text NOT NULL,
	`action` text NOT NULL,
	`delta` integer NOT NULL,
	`stock_before` integer NOT NULL,
	`stock_after` integer NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_inventory_events_item` ON `inventory_events` (`item_id`,`id`);--> statement-breakpoint
CREATE TABLE `mutation_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`payload` text NOT NULL,
	`valid` integer NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT "mutation_revision_valid" CHECK("mutation_requests"."valid" = 1)
);
--> statement-breakpoint
ALTER TABLE `items` ADD `inventory_revision` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `order_lines` ADD `item_name` text;--> statement-breakpoint
ALTER TABLE `order_lines` ADD `supplier_name` text;--> statement-breakpoint
ALTER TABLE `order_lines` ADD `supplier_id_at_order` integer;--> statement-breakpoint
ALTER TABLE `order_lines` ADD `unit_name_at_order` text;--> statement-breakpoint
ALTER TABLE `order_lines` ADD `inventory_revision_at_receipt` integer;