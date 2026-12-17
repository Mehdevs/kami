import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import type { LogCategory } from "../../logs";

export const logs = sqliteTable(
  "logs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    guildId: text("guild_id").notNull(),
    category: text("category").$type<LogCategory>().notNull(),
    event: text("event").notNull(),
    actorId: text("actor_id"),
    targetId: text("target_id"),
    channelId: text("channel_id"),
    summary: text("summary").notNull(),
    data: text("data", { mode: "json" }).$type<Record<string, unknown>>(),
    createdAt: integer("created_at").notNull().$defaultFn(() => Date.now()),
  },
  (t) => [
    index("logs_guild_created_idx").on(t.guildId, t.createdAt),
    index("logs_category_idx").on(t.guildId, t.category, t.createdAt),
    index("logs_actor_idx").on(t.actorId),
    index("logs_target_idx").on(t.targetId),
  ],
);

export interface CachedAttachment {
  id: string;
  name: string;
  url: string;
  size: number;
  contentType: string | null;
  localPath: string | null;
}

export const messageCache = sqliteTable(
  "message_cache",
  {
    messageId: text("message_id").primaryKey(),
    guildId: text("guild_id").notNull(),
    channelId: text("channel_id").notNull(),
    authorId: text("author_id").notNull(),
    content: text("content").notNull().default(""),
    previousContent: text("previous_content"),
    attachments: text("attachments", { mode: "json" }).$type<CachedAttachment[]>().notNull().default([]),
    embedsCount: integer("embeds_count").notNull().default(0),
    createdAt: integer("created_at").notNull(),
    editedAt: integer("edited_at"),
    deletedAt: integer("deleted_at"),
  },
  (t) => [index("message_cache_created_idx").on(t.createdAt), index("message_cache_channel_idx").on(t.channelId)],
);

export const voiceSessions = sqliteTable(
  "voice_sessions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    guildId: text("guild_id").notNull(),
    userId: text("user_id").notNull(),
    channelId: text("channel_id").notNull(),
    joinedAt: integer("joined_at").notNull(),
    leftAt: integer("left_at"),
    durationMs: integer("duration_ms"),
  },
  (t) => [index("voice_sessions_user_idx").on(t.guildId, t.userId), index("voice_sessions_open_idx").on(t.leftAt)],
);
