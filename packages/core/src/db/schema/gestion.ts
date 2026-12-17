import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

const now = () => Date.now();

export const inviteCache = sqliteTable(
  "invite_cache",
  {
    guildId: text("guild_id").notNull(),
    code: text("code").notNull(),
    inviterId: text("inviter_id"),
    uses: integer("uses").notNull().default(0),
    maxUses: integer("max_uses").notNull().default(0),
    expiresAt: integer("expires_at"),
  },
  (t) => [primaryKey({ columns: [t.guildId, t.code] })],
);

export type JoinType = "normal" | "vanity" | "unknown" | "fake" | "bot";

export const memberInvites = sqliteTable(
  "member_invites",
  {
    guildId: text("guild_id").notNull(),
    userId: text("user_id").notNull(),
    inviterId: text("inviter_id"),
    code: text("code"),
    type: text("type").$type<JoinType>().notNull().default("normal"),
    joinedAt: integer("joined_at").notNull().$defaultFn(now),
    leftAt: integer("left_at"),
  },
  (t) => [primaryKey({ columns: [t.guildId, t.userId] }), index("member_invites_inviter_idx").on(t.guildId, t.inviterId)],
);

export const inviteBonus = sqliteTable(
  "invite_bonus",
  {
    guildId: text("guild_id").notNull(),
    userId: text("user_id").notNull(),
    bonus: integer("bonus").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.guildId, t.userId] })],
);

export const levels = sqliteTable(
  "levels",
  {
    guildId: text("guild_id").notNull(),
    userId: text("user_id").notNull(),
    xp: integer("xp").notNull().default(0),
    level: integer("level").notNull().default(0),
    messages: integer("messages").notNull().default(0),
    voiceSeconds: integer("voice_seconds").notNull().default(0),
    lastXpAt: integer("last_xp_at").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.guildId, t.userId] }), index("levels_xp_idx").on(t.guildId, t.xp)],
);

export const rewards = sqliteTable(
  "rewards",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    guildId: text("guild_id").notNull(),
    type: text("type").$type<"level" | "invite">().notNull(),
    threshold: integer("threshold").notNull(),
    roleId: text("role_id").notNull(),
  },
  (t) => [index("rewards_guild_idx").on(t.guildId, t.type)],
);

export interface GiveawayRequirements {
  roleId?: string;
  minLevel?: number;
  minInvites?: number;
  minAccountAgeDays?: number;
}

export const giveaways = sqliteTable(
  "giveaways",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    guildId: text("guild_id").notNull(),
    channelId: text("channel_id").notNull(),
    messageId: text("message_id"),
    prize: text("prize").notNull(),
    winnersCount: integer("winners_count").notNull().default(1),
    hostId: text("host_id").notNull(),
    endsAt: integer("ends_at").notNull(),
    ended: integer("ended", { mode: "boolean" }).notNull().default(false),
    winnerIds: text("winner_ids", { mode: "json" }).$type<string[]>().notNull().default([]),
    requirements: text("requirements", { mode: "json" }).$type<GiveawayRequirements>().notNull().default({}),
    createdAt: integer("created_at").notNull().$defaultFn(now),
  },
  (t) => [index("giveaways_open_idx").on(t.ended, t.endsAt)],
);

export const giveawayEntries = sqliteTable(
  "giveaway_entries",
  {
    giveawayId: integer("giveaway_id").notNull(),
    userId: text("user_id").notNull(),
  },
  (t) => [primaryKey({ columns: [t.giveawayId, t.userId] })],
);

export interface RolemenuOption {
  roleId: string;
  label: string;
  emoji?: string;
  description?: string;
}

export const rolemenus = sqliteTable("rolemenus", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  guildId: text("guild_id").notNull(),
  channelId: text("channel_id").notNull(),
  messageId: text("message_id"),
  mode: text("mode").$type<"buttons" | "select" | "reactions">().notNull(),
  title: text("title").notNull(),
  description: text("description"),
  options: text("options", { mode: "json" }).$type<RolemenuOption[]>().notNull().default([]),
  maxValues: integer("max_values").notNull().default(25),
  exclusive: integer("exclusive", { mode: "boolean" }).notNull().default(false),
  createdAt: integer("created_at").notNull().$defaultFn(now),
});

export const tempvocChannels = sqliteTable("tempvoc_channels", {
  channelId: text("channel_id").primaryKey(),
  guildId: text("guild_id").notNull(),
  ownerId: text("owner_id").notNull(),
  createdAt: integer("created_at").notNull().$defaultFn(now),
});

export const customCommands = sqliteTable(
  "custom_commands",
  {
    guildId: text("guild_id").notNull(),
    name: text("name").notNull(),
    response: text("response").notNull(),
    createdBy: text("created_by").notNull(),
    createdAt: integer("created_at").notNull().$defaultFn(now),
  },
  (t) => [primaryKey({ columns: [t.guildId, t.name] })],
);

export const serverBackups = sqliteTable("server_backups", {
  id: text("id").primaryKey(),
  guildId: text("guild_id").notNull(),
  name: text("name").notNull(),
  kind: text("kind").$type<"server" | "emoji">().notNull().default("server"),
  filePath: text("file_path").notNull(),
  sizeBytes: integer("size_bytes").notNull().default(0),
  createdBy: text("created_by").notNull(),
  createdAt: integer("created_at").notNull().$defaultFn(now),
});

export const stickyState = sqliteTable("sticky_state", {
  channelId: text("channel_id").primaryKey(),
  lastMessageId: text("last_message_id"),
});
