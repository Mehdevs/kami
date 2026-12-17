CREATE TABLE `blacklist` (
	`user_id` text PRIMARY KEY NOT NULL,
	`reason` text,
	`added_by` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `blacklist_rank` (
	`user_id` text PRIMARY KEY NOT NULL,
	`added_by` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `bot_owners` (
	`user_id` text PRIMARY KEY NOT NULL,
	`added_by` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `dashboard_audit` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` text NOT NULL,
	`guild_id` text,
	`action` text NOT NULL,
	`details` text,
	`ip` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `dashboard_audit_created_idx` ON `dashboard_audit` (`created_at`);--> statement-breakpoint
CREATE TABLE `dashboard_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`username` text NOT NULL,
	`avatar` text,
	`ip` text,
	`user_agent` text,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`revoked_at` integer
);
--> statement-breakpoint
CREATE TABLE `guild_settings` (
	`guild_id` text PRIMARY KEY NOT NULL,
	`settings` text DEFAULT '{}' NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `kv` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `perm_roles` (
	`guild_id` text NOT NULL,
	`role_id` text NOT NULL,
	`perm` text NOT NULL,
	PRIMARY KEY(`guild_id`, `role_id`, `perm`)
);
--> statement-breakpoint
CREATE TABLE `public_channels` (
	`guild_id` text NOT NULL,
	`channel_id` text NOT NULL,
	PRIMARY KEY(`guild_id`, `channel_id`)
);
--> statement-breakpoint
CREATE TABLE `whitelist` (
	`guild_id` text NOT NULL,
	`user_id` text NOT NULL,
	`added_by` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`guild_id`, `user_id`)
);
--> statement-breakpoint
CREATE TABLE `sanctions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`guild_id` text NOT NULL,
	`user_id` text NOT NULL,
	`moderator_id` text NOT NULL,
	`type` text NOT NULL,
	`reason` text,
	`duration_ms` integer,
	`expires_at` integer,
	`active` integer DEFAULT true NOT NULL,
	`source` text DEFAULT 'command' NOT NULL,
	`revoked_by` text,
	`revoked_at` integer,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `sanctions_guild_user_idx` ON `sanctions` (`guild_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `sanctions_expiry_idx` ON `sanctions` (`active`,`expires_at`);--> statement-breakpoint
CREATE TABLE `logs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`guild_id` text NOT NULL,
	`category` text NOT NULL,
	`event` text NOT NULL,
	`actor_id` text,
	`target_id` text,
	`channel_id` text,
	`summary` text NOT NULL,
	`data` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `logs_guild_created_idx` ON `logs` (`guild_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `logs_category_idx` ON `logs` (`guild_id`,`category`,`created_at`);--> statement-breakpoint
CREATE INDEX `logs_actor_idx` ON `logs` (`actor_id`);--> statement-breakpoint
CREATE INDEX `logs_target_idx` ON `logs` (`target_id`);--> statement-breakpoint
CREATE TABLE `message_cache` (
	`message_id` text PRIMARY KEY NOT NULL,
	`guild_id` text NOT NULL,
	`channel_id` text NOT NULL,
	`author_id` text NOT NULL,
	`content` text DEFAULT '' NOT NULL,
	`previous_content` text,
	`attachments` text DEFAULT '[]' NOT NULL,
	`embeds_count` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`edited_at` integer,
	`deleted_at` integer
);
--> statement-breakpoint
CREATE INDEX `message_cache_created_idx` ON `message_cache` (`created_at`);--> statement-breakpoint
CREATE INDEX `message_cache_channel_idx` ON `message_cache` (`channel_id`);--> statement-breakpoint
CREATE TABLE `voice_sessions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`guild_id` text NOT NULL,
	`user_id` text NOT NULL,
	`channel_id` text NOT NULL,
	`joined_at` integer NOT NULL,
	`left_at` integer,
	`duration_ms` integer
);
--> statement-breakpoint
CREATE INDEX `voice_sessions_user_idx` ON `voice_sessions` (`guild_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `voice_sessions_open_idx` ON `voice_sessions` (`left_at`);--> statement-breakpoint
CREATE TABLE `raid_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`guild_id` text NOT NULL,
	`module` text NOT NULL,
	`executor_id` text,
	`target_id` text,
	`action` text NOT NULL,
	`restored` integer DEFAULT false NOT NULL,
	`details` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `raid_events_guild_idx` ON `raid_events` (`guild_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `snapshots` (
	`id` text PRIMARY KEY NOT NULL,
	`guild_id` text NOT NULL,
	`type` text NOT NULL,
	`entity_id` text NOT NULL,
	`data` text NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `snapshots_guild_idx` ON `snapshots` (`guild_id`,`type`);--> statement-breakpoint
CREATE TABLE `custom_commands` (
	`guild_id` text NOT NULL,
	`name` text NOT NULL,
	`response` text NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`guild_id`, `name`)
);
--> statement-breakpoint
CREATE TABLE `giveaway_entries` (
	`giveaway_id` integer NOT NULL,
	`user_id` text NOT NULL,
	PRIMARY KEY(`giveaway_id`, `user_id`)
);
--> statement-breakpoint
CREATE TABLE `giveaways` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`guild_id` text NOT NULL,
	`channel_id` text NOT NULL,
	`message_id` text,
	`prize` text NOT NULL,
	`winners_count` integer DEFAULT 1 NOT NULL,
	`host_id` text NOT NULL,
	`ends_at` integer NOT NULL,
	`ended` integer DEFAULT false NOT NULL,
	`winner_ids` text DEFAULT '[]' NOT NULL,
	`requirements` text DEFAULT '{}' NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `giveaways_open_idx` ON `giveaways` (`ended`,`ends_at`);--> statement-breakpoint
CREATE TABLE `invite_bonus` (
	`guild_id` text NOT NULL,
	`user_id` text NOT NULL,
	`bonus` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`guild_id`, `user_id`)
);
--> statement-breakpoint
CREATE TABLE `invite_cache` (
	`guild_id` text NOT NULL,
	`code` text NOT NULL,
	`inviter_id` text,
	`uses` integer DEFAULT 0 NOT NULL,
	`max_uses` integer DEFAULT 0 NOT NULL,
	`expires_at` integer,
	PRIMARY KEY(`guild_id`, `code`)
);
--> statement-breakpoint
CREATE TABLE `levels` (
	`guild_id` text NOT NULL,
	`user_id` text NOT NULL,
	`xp` integer DEFAULT 0 NOT NULL,
	`level` integer DEFAULT 0 NOT NULL,
	`messages` integer DEFAULT 0 NOT NULL,
	`voice_seconds` integer DEFAULT 0 NOT NULL,
	`last_xp_at` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`guild_id`, `user_id`)
);
--> statement-breakpoint
CREATE INDEX `levels_xp_idx` ON `levels` (`guild_id`,`xp`);--> statement-breakpoint
CREATE TABLE `member_invites` (
	`guild_id` text NOT NULL,
	`user_id` text NOT NULL,
	`inviter_id` text,
	`code` text,
	`type` text DEFAULT 'normal' NOT NULL,
	`joined_at` integer NOT NULL,
	`left_at` integer,
	PRIMARY KEY(`guild_id`, `user_id`)
);
--> statement-breakpoint
CREATE INDEX `member_invites_inviter_idx` ON `member_invites` (`guild_id`,`inviter_id`);--> statement-breakpoint
CREATE TABLE `rewards` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`guild_id` text NOT NULL,
	`type` text NOT NULL,
	`threshold` integer NOT NULL,
	`role_id` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `rewards_guild_idx` ON `rewards` (`guild_id`,`type`);--> statement-breakpoint
CREATE TABLE `rolemenus` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`guild_id` text NOT NULL,
	`channel_id` text NOT NULL,
	`message_id` text,
	`mode` text NOT NULL,
	`title` text NOT NULL,
	`description` text,
	`options` text DEFAULT '[]' NOT NULL,
	`max_values` integer DEFAULT 25 NOT NULL,
	`exclusive` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `server_backups` (
	`id` text PRIMARY KEY NOT NULL,
	`guild_id` text NOT NULL,
	`name` text NOT NULL,
	`kind` text DEFAULT 'server' NOT NULL,
	`file_path` text NOT NULL,
	`size_bytes` integer DEFAULT 0 NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `sticky_state` (
	`channel_id` text PRIMARY KEY NOT NULL,
	`last_message_id` text
);
--> statement-breakpoint
CREATE TABLE `tempvoc_channels` (
	`channel_id` text PRIMARY KEY NOT NULL,
	`guild_id` text NOT NULL,
	`owner_id` text NOT NULL,
	`created_at` integer NOT NULL
);
