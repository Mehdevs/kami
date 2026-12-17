import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export type SanctionType =
  | "warn"
  | "timeout"
  | "mute"
  | "unmute"
  | "kick"
  | "ban"
  | "tempban"
  | "unban"
  | "derank"
  | "blacklist";

export type SanctionSource = "command" | "dashboard" | "antiraid" | "automod" | "auto-warn" | "manual";

export const sanctions = sqliteTable(
  "sanctions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    guildId: text("guild_id").notNull(),
    userId: text("user_id").notNull(),
    moderatorId: text("moderator_id").notNull(),
    type: text("type").$type<SanctionType>().notNull(),
    reason: text("reason"),
    durationMs: integer("duration_ms"),
    expiresAt: integer("expires_at"),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    source: text("source").$type<SanctionSource>().notNull().default("command"),
    revokedBy: text("revoked_by"),
    revokedAt: integer("revoked_at"),
    createdAt: integer("created_at").notNull().$defaultFn(() => Date.now()),
  },
  (t) => [
    index("sanctions_guild_user_idx").on(t.guildId, t.userId),
    index("sanctions_expiry_idx").on(t.active, t.expiresAt),
  ],
);
