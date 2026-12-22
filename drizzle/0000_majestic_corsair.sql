CREATE TABLE `claims` (
	`key` text PRIMARY KEY NOT NULL,
	`expires` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `devices` (
	`device` text PRIMARY KEY NOT NULL,
	`station` text NOT NULL,
	`grade` text NOT NULL,
	`watch` integer NOT NULL,
	`revision` text NOT NULL,
	`test_at` integer
);
