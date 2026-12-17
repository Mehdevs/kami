import { z } from "zod";
import type { LogCategory } from "./logs";

const snowflake = z.string().regex(/^\d{15,22}$/, "ID Discord invalide");
const reason = z.string().max(512).optional();

const embedField = z.object({ name: z.string().max(256), value: z.string().max(1024), inline: z.boolean().optional() });
export const apiEmbed = z.object({
  title: z.string().max(256).optional(),
  description: z.string().max(4096).optional(),
  url: z.string().url().optional(),
  color: z.number().int().min(0).max(0xffffff).optional(),
  footer: z.object({ text: z.string().max(2048), icon_url: z.string().url().optional() }).optional(),
  image: z.object({ url: z.string().url() }).optional(),
  thumbnail: z.object({ url: z.string().url() }).optional(),
  author: z.object({ name: z.string().max(256), url: z.string().url().optional(), icon_url: z.string().url().optional() }).optional(),
  fields: z.array(embedField).max(25).optional(),
  timestamp: z.string().optional(),
});

export const actionSchemas = {
  "mod.ban": z.object({ userId: snowflake, reason, durationMs: z.number().int().positive().optional(), deleteMessageSeconds: z.number().int().min(0).max(604800).optional() }),
  "mod.unban": z.object({ userId: snowflake, reason }),
  "mod.kick": z.object({ userId: snowflake, reason }),
  "mod.timeout": z.object({ userId: snowflake, durationMs: z.number().int().positive().max(28 * 86_400_000), reason }),
  "mod.untimeout": z.object({ userId: snowflake, reason }),
  "mod.warn": z.object({ userId: snowflake, reason: z.string().min(1).max(512) }),
  "mod.derank": z.object({ userId: snowflake, reason }),
  "mod.revokeSanction": z.object({ sanctionId: z.number().int().positive() }),

  "bl.add": z.object({ userId: snowflake, reason }),
  "bl.remove": z.object({ userId: snowflake }),

  "antiraid.raidmode": z.object({ enabled: z.boolean() }),
  "antiraid.secur": z.object({ level: z.enum(["off", "on", "max"]) }),
  "antiraid.lockAll": z.object({ locked: z.boolean() }),
  "antiraid.snapshot": z.object({}),

  "message.send": z.object({ channelId: snowflake, content: z.string().max(2000).optional(), embeds: z.array(apiEmbed).max(10).optional() }),

  "backup.create": z.object({ name: z.string().min(1).max(100), kind: z.enum(["server", "emoji"]).default("server") }),
  "backup.load": z.object({ backupId: z.string().min(1), deleteExisting: z.boolean().default(false) }),

  "giveaway.create": z.object({
    channelId: snowflake,
    prize: z.string().min(1).max(200),
    winners: z.number().int().min(1).max(50),
    durationMs: z.number().int().positive(),
    requirements: z
      .object({ roleId: snowflake.optional(), minLevel: z.number().int().optional(), minInvites: z.number().int().optional(), minAccountAgeDays: z.number().int().optional() })
      .default({}),
  }),
  "giveaway.end": z.object({ giveawayId: z.number().int().positive() }),
  "giveaway.reroll": z.object({ giveawayId: z.number().int().positive(), winners: z.number().int().min(1).max(50).optional() }),

  "rolemenu.publish": z.object({ rolemenuId: z.number().int().positive() }),
  "counters.refresh": z.object({}),

  "bot.setPresence": z.object({
    status: z.enum(["online", "idle", "dnd", "invisible"]),
    activityType: z.enum(["playing", "watching", "listening", "competing", "custom", "none"]),
    activityText: z.string().max(128).default(""),
  }),
  "bot.setProfile": z.object({ username: z.string().min(2).max(32).optional(), avatarUrl: z.string().url().optional() }),

  "setup.run": z.object({ force: z.boolean().default(false), create: z.boolean().default(true) }),
} as const;

export type ActionName = keyof typeof actionSchemas;
export type ActionInput<N extends ActionName> = z.input<(typeof actionSchemas)[N]>;
export type ActionParsed<N extends ActionName> = z.output<(typeof actionSchemas)[N]>;

export interface ActionResult<T = unknown> {
  ok: boolean;
  result?: T;
  error?: string;
}

export interface GuildSummary {
  id: string;
  name: string;
  icon: string | null;
  memberCount: number;
  ownerId: string;
}

export interface BotStatus {
  online: boolean;
  user: { id: string; tag: string; avatar: string | null } | null;
  pingMs: number;
  uptimeMs: number;
  memoryMb: number;
  guilds: GuildSummary[];
  version: string;
  startedAt: number;
}

export interface ChannelMeta {
  id: string;
  name: string;
  type: "text" | "voice" | "category" | "forum" | "announcement" | "stage" | "thread" | "other";
  parentId: string | null;
  position: number;
}

export interface RoleMeta {
  id: string;
  name: string;
  color: string;
  position: number;
  managed: boolean;
  permissions: string;
  dangerous: boolean;
}

export interface GuildMeta {
  guild: GuildSummary;
  channels: ChannelMeta[];
  roles: RoleMeta[];
  emojis: { id: string; name: string; animated: boolean }[];
  forumTags: Record<string, { id: string; name: string }[]>;
}

export interface MemberSummary {
  id: string;
  tag: string;
  displayName: string;
  avatar: string | null;
  bot: boolean;
  roles: string[];
  joinedAt: number | null;
  createdAt: number;
}

export interface LiveLogEvent {
  type: "log";
  log: {
    id: number;
    guildId: string;
    category: LogCategory;
    event: string;
    summary: string;
    actorId: string | null;
    targetId: string | null;
    channelId: string | null;
    createdAt: number;
  };
}

export interface LiveStatusEvent {
  type: "status";
  status: BotStatus;
}

export type LiveEvent = LiveLogEvent | LiveStatusEvent;

export const INTERNAL_ROUTES = {
  status: "/status",
  guildMeta: (guildId: string) => `/guilds/${guildId}/meta`,
  memberSearch: (guildId: string, q: string) => `/guilds/${guildId}/members?q=${encodeURIComponent(q)}`,
  user: (userId: string) => `/users/${userId}`,
  reloadSettings: (guildId: string) => `/guilds/${guildId}/settings/reload`,
  action: (guildId: string, action: ActionName) => `/guilds/${guildId}/actions/${action}`,
  events: "/events",
} as const;
