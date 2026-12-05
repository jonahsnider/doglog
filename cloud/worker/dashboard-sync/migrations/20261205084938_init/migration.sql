CREATE TABLE `dashboard` (
	`id` integer PRIMARY KEY,
	`epoch` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `revoked` (
	`membership_id` text PRIMARY KEY
);
--> statement-breakpoint
CREATE TABLE `staged` (
	`id` integer PRIMARY KEY,
	`epoch` integer NOT NULL,
	`base_seq` integer NOT NULL,
	`staged_at` integer NOT NULL,
	`data` blob NOT NULL
);
--> statement-breakpoint
CREATE TABLE `updates` (
	`seq` integer PRIMARY KEY,
	`data` blob NOT NULL
);
