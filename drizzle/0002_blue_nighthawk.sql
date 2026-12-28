CREATE TABLE `validation_closes` (
	`day` integer PRIMARY KEY NOT NULL,
	`captured_at` integer NOT NULL,
	`schedule_slot` integer,
	`payload` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `validation_closes_schedule_slot_unique` ON `validation_closes` (`schedule_slot`);