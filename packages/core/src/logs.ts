export const LOG_CATEGORIES = [
  "messages",
  "members",
  "moderation",
  "voice",
  "server",
  "roles",
  "invites",
  "boosts",
  "bot",
  "raid",
  "dashboard",
] as const;

export type LogCategory = (typeof LOG_CATEGORIES)[number];

export const LOG_CATEGORY_LABELS: Record<LogCategory, string> = {
  messages: "Messages",
  members: "Membres",
  moderation: "Modération",
  voice: "Vocal",
  server: "Serveur",
  roles: "Rôles",
  invites: "Invitations",
  boosts: "Boosts",
  bot: "Commandes du bot",
  raid: "Anti-raid",
  dashboard: "Dashboard",
};

export interface LogEntryInput {
  guildId: string;
  category: LogCategory;
  event: string;
  summary: string;
  actorId?: string | null;
  targetId?: string | null;
  channelId?: string | null;
  data?: Record<string, unknown>;
}
