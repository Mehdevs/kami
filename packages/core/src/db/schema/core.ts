import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

const now = () => Date.now();

export const guildSettings = sqliteTable("guild_settings", {
  guildId: text("guild_id").primaryKey(),
  settings: text("settings", { mode: "json" }).$type<Record<string, unknown>>().notNull().default({}),
  updatedAt: integer("updated_at").notNull().$defaultFn(now),
});

export const botOwners = sqliteTable("bot_owners", {
  userId: text("user_id").primaryKey(),
  addedBy: text("added_by").notNull(),
  createdAt: integer("created_at").notNull().$defaultFn(now),
});

export const whitelist = sqliteTable(
  "whitelist",
  {
    guildId: text("guild_id").notNull(),
    userId: text("user_id").notNull(),
    addedBy: text("added_by").notNull(),
    createdAt: integer("created_at").notNull().$defaultFn(now),
  },
  (t) => [primaryKey({ columns: [t.guildId, t.userId] })],
);

export const blacklist = sqliteTable("blacklist", {
  userId: text("user_id").primaryKey(),
  reason: text("reason"),
  addedBy: text("added_by").notNull(),
  createdAt: integer("created_at").notNull().$defaultFn(now),
});

export const blacklistRank = sqliteTable("blacklist_rank", {
  userId: text("user_id").primaryKey(),
  addedBy: text("added_by").notNull(),
  createdAt: integer("created_at").notNull().$defaultFn(now),
});

export type RolePerm = "mods" | "admin" | "owner" | "giveaway";

export const permRoles = sqliteTable(
  "perm_roles",
  {
    guildId: text("guild_id").notNull(),
    roleId: text("role_id").notNull(),
    perm: text("perm").$type<RolePerm>().notNull(),
  },
  (t) => [primaryKey({ columns: [t.guildId, t.roleId, t.perm] })],
);

export const publicChannels = sqliteTable(
  "public_channels",
  {
    guildId: text("guild_id").notNull(),
    channelId: text("channel_id").notNull(),
  },
  (t) => [primaryKey({ columns: [t.guildId, t.channelId] })],
);

export const dashboardSessions = sqliteTable("dashboard_sessions", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  username: text("username").notNull(),
  avatar: text("avatar"),
  ip: text("ip"),
  userAgent: text("user_agent"),
  createdAt: integer("created_at").notNull().$defaultFn(now),
  expiresAt: integer("expires_at").notNull(),
  revokedAt: integer("revoked_at"),
});

export const dashboardAudit = sqliteTable(
  "dashboard_audit",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: text("user_id").notNull(),
    guildId: text("guild_id"),
    action: text("action").notNull(),
    details: text("details", { mode: "json" }).$type<Record<string, unknown>>(),
    ip: text("ip"),
    createdAt: integer("created_at").notNull().$defaultFn(now),
  },
  (t) => [index("dashboard_audit_created_idx").on(t.createdAt)],
);

export const kv = sqliteTable("kv", {
  key: text("key").primaryKey(),
  value: text("value", { mode: "json" }).$type<unknown>(),
  updatedAt: integer("updated_at").notNull().$defaultFn(now),
});
