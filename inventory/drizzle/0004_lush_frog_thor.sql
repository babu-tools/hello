CREATE TABLE `order_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`order_line_id` integer NOT NULL,
	`event_type` text NOT NULL,
	`received_delta` integer DEFAULT 0 NOT NULL,
	`cancelled_delta` integer DEFAULT 0 NOT NULL,
	`warehouse_delta` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`order_line_id`) REFERENCES `order_lines`(`id`) ON UPDATE no action ON DELETE no action
);
