CREATE TABLE `frozen` (
	`id` integer PRIMARY KEY
);
--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_dashboard` (
	`id` integer PRIMARY KEY,
	`dashboard_id` text DEFAULT '' NOT NULL UNIQUE,
	`epoch` integer NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_dashboard`(`id`, `epoch`) SELECT `id`, `epoch` FROM `dashboard`;--> statement-breakpoint
DROP TABLE `dashboard`;--> statement-breakpoint
ALTER TABLE `__new_dashboard` RENAME TO `dashboard`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_staged` (
	`id` integer PRIMARY KEY,
	`dashboard_id` text DEFAULT '' NOT NULL UNIQUE,
	`epoch` integer NOT NULL,
	`base_seq` integer NOT NULL,
	`staged_at` integer NOT NULL,
	`data` blob NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_staged`(`id`, `epoch`, `base_seq`, `staged_at`, `data`) SELECT `id`, `epoch`, `base_seq`, `staged_at`, `data` FROM `staged`;--> statement-breakpoint
DROP TABLE `staged`;--> statement-breakpoint
ALTER TABLE `__new_staged` RENAME TO `staged`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_updates` (
	`dashboard_id` text DEFAULT '' NOT NULL,
	`seq` integer NOT NULL,
	`data` blob NOT NULL,
	CONSTRAINT `updates_pk` PRIMARY KEY(`dashboard_id`, `seq`)
);
--> statement-breakpoint
INSERT INTO `__new_updates`(`seq`, `data`) SELECT `seq`, `data` FROM `updates`;--> statement-breakpoint
DROP TABLE `updates`;--> statement-breakpoint
ALTER TABLE `__new_updates` RENAME TO `updates`;--> statement-breakpoint
PRAGMA foreign_keys=ON;