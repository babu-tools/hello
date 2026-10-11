CREATE TABLE `items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`unit_name` text DEFAULT '個' NOT NULL,
	`units_per_case` integer DEFAULT 1 NOT NULL,
	`store_base_units` integer DEFAULT 0 NOT NULL,
	`reorder_line_units` integer DEFAULT 0 NOT NULL,
	`fixed_order_cases` integer DEFAULT 1 NOT NULL,
	`lead_days` integer DEFAULT 1 NOT NULL,
	`warehouse_units` integer DEFAULT 0 NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `order_lines` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`item_id` integer NOT NULL,
	`batch_id` text,
	`cases` integer NOT NULL,
	`units_per_case` integer NOT NULL,
	`received_units` integer DEFAULT 0 NOT NULL,
	`cancelled_units` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`sent_at` text,
	`due_date` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
