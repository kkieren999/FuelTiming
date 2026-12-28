CREATE TABLE `background_status` (
	`id` integer PRIMARY KEY NOT NULL,
	`checked_at` integer NOT NULL,
	`checked` integer NOT NULL,
	`accepted` integer NOT NULL,
	`failed` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `devices` ADD `sealed` text;--> statement-breakpoint
ALTER TABLE `devices` ADD `monitor_until` integer;--> statement-breakpoint
ALTER TABLE `devices` ADD `demo_start` integer;--> statement-breakpoint
ALTER TABLE `devices` ADD `horizon` integer;--> statement-breakpoint
ALTER TABLE `devices` ADD `plan_id` text;--> statement-breakpoint
ALTER TABLE `devices` ADD `last_state` text;--> statement-breakpoint
ALTER TABLE `devices` ADD `last_checked` integer;--> statement-breakpoint
ALTER TABLE `devices` ADD `last_alert` integer;--> statement-breakpoint
ALTER TABLE `devices` ADD `last_alert_kind` text;