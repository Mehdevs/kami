import type { GuildSummary } from "@kami/core/api";
import { guildSettings } from "@kami/core/db";
import { getBotStatus } from "./bot";
import { db } from "./db";

export interface GuildEntry {
  id: string;
  name: string;
  icon: string | null;
  memberCount: number | null;
  live: boolean;
}

export async function listGuilds(): Promise<{ guilds: GuildEntry[]; online: boolean }> {
  const status = await getBotStatus();
  const live: GuildSummary[] = status?.guilds ?? [];
  const known = db().select({ guildId: guildSettings.guildId }).from(guildSettings).all();
  const map = new Map<string, GuildEntry>();
  for (const g of live) map.set(g.id, { id: g.id, name: g.name, icon: g.icon, memberCount: g.memberCount, live: true });
  for (const k of known) if (!map.has(k.guildId)) map.set(k.guildId, { id: k.guildId, name: `Serveur ${k.guildId}`, icon: null, memberCount: null, live: false });
  return { guilds: [...map.values()], online: !!status?.online };
}
