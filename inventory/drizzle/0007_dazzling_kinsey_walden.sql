CREATE TABLE `stock_movements` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`batch_id` text NOT NULL,
	`item_id` integer NOT NULL,
	`item_name` text NOT NULL,
	`units` integer NOT NULL,
	`units_per_case` integer NOT NULL,
	`unit_name` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`batch_id`) REFERENCES `withdrawal_batches`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `withdrawal_batches` (
	`id` text PRIMARY KEY NOT NULL,
	`payload` text NOT NULL,
	`valid` integer NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT "withdrawal_batch_valid" CHECK("withdrawal_batches"."valid" = 1)
);
