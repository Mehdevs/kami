import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const raidEvents = sqliteTable(
  "raid_events",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    guildId: text("guild_id").notNull(),
    module: text("module").notNull(),
    executorId: text("executor_id"),
    targetId: text("target_id"),
    action: text("action").notNull(),
    restored: integer("restored", { mode: "boolean" }).notNull().default(false),
    details: text("details", { mode: "json" }).$type<Record<string, unknown>>(),
    createdAt: integer("created_at").notNull().$defaultFn(() => Date.now()),
  },
  (t) => [index("raid_events_guild_idx").on(t.guildId, t.createdAt)],
);

export const snapshots = sqliteTable(
  "snapshots",
  {
    id: text("id").primaryKey(),
    guildId: text("guild_id").notNull(),
    type: text("type").$type<"channel" | "role">().notNull(),
    entityId: text("entity_id").notNull(),
    data: text("data", { mode: "json" }).$type<Record<string, unknown>>().notNull(),
    updatedAt: integer("updated_at").notNull().$defaultFn(() => Date.now()),
  },
  (t) => [index("snapshots_guild_idx").on(t.guildId, t.type)],
);
