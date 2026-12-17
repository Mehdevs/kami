import type { GuildMeta } from "@kami/core/api";
import type { MetaLite } from "@/components/client/pickers";
import { getGuildMeta } from "./bot";

export async function loadMeta(guildId: string): Promise<{ meta: GuildMeta | null; lite: MetaLite | null }> {
  const meta = await getGuildMeta(guildId);
  return { meta, lite: meta ? { channels: meta.channels, roles: meta.roles } : null };
}

export function channelName(meta: GuildMeta | null, id: string | null | undefined): string {
  if (!id) return "—";
  const c = meta?.channels.find((x) => x.id === id);
  return c ? `#${c.name}` : `#${id}`;
}

export function roleName(meta: GuildMeta | null, id: string | null | undefined): string {
  if (!id) return "—";
  const r = meta?.roles.find((x) => x.id === id);
  return r ? `@${r.name}` : `@${id}`;
}
