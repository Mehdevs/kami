import { ANTIRAID_MODULES, type AntiraidModuleId, type AntiraidSettings, type Punishment } from "@kami/core/settings";
import { raidEvents } from "@kami/core/db";
import type { Guild } from "discord.js";
import { COLORS } from "../../framework/embeds";
import type { Kami } from "../../framework/kami";
import { canManageMember, derank, errorMessage } from "../../framework/util";
import { SlidingWindow } from "./logic";

export const windows = new SlidingWindow();

export function conf(kami: Kami, guildId: string): AntiraidSettings {
  return kami.settings.section(guildId, "antiraid");
}

export function moduleConf(kami: Kami, guildId: string, id: AntiraidModuleId) {
  return conf(kami, guildId).modules[id];
}

/** Vrai si l'utilisateur échappe au module (confiance absolue, ou whitelist si autorisée). */
export function isExempt(kami: Kami, guild: Guild, userId: string, id: AntiraidModuleId): boolean {
  if (kami.perms.isTrusted(guild, userId)) return true;
  return moduleConf(kami, guild.id, id).bypassWhitelist && kami.perms.isWhitelisted(guild.id, userId);
}

/** Enregistre une action dans la fenêtre du module ; renvoie vrai si le seuil est atteint (la fenêtre est alors remise à zéro). */
export function reachThreshold(kami: Kami, guildId: string, id: AntiraidModuleId, executorId: string, count = 1, ref?: string): { reached: boolean; count: number; refs: string[] } {
  const m = moduleConf(kami, guildId, id);
  const key = `${guildId}:${id}:${executorId}`;
  const n = windows.hit(key, m.windowSec * 1000, count, ref);
  if (n < m.limit) return { reached: false, count: n, refs: [] };
  const refs = windows.refs(key);
  windows.reset(key);
  return { reached: true, count: n, refs };
}

export function punishmentOf(kami: Kami, guildId: string, id: AntiraidModuleId): Punishment {
  const s = conf(kami, guildId);
  const p = s.modules[id].punishment;
  return p === "default" ? s.defaultPunishment : p;
}

const PUNISH_LABEL: Record<Punishment, string> = { derank: "Derank", kick: "Expulsion", ban: "Bannissement" };

export async function punish(kami: Kami, guild: Guild, userId: string, id: AntiraidModuleId, reason: string): Promise<string> {
  if (kami.perms.isTrusted(guild, userId)) return "Aucune (membre de confiance)";
  let p = punishmentOf(kami, guild.id, id);
  const member = await guild.members.fetch(userId).catch(() => null);
  if (member?.user.bot && p === "derank") p = "kick";
  const fullReason = `Anti-raid Fucord (${ANTIRAID_MODULES[id].label}) : ${reason}`.slice(0, 512);
  try {
    if (!member) {
      if (p !== "ban") return "Aucune (membre absent du serveur)";
      await guild.bans.create(userId, { reason: fullReason });
      return PUNISH_LABEL.ban;
    }
    if (!canManageMember(member)) return `Impossible (${PUNISH_LABEL[p]} : rôle du membre au-dessus du bot)`;
    if (p === "derank") {
      const n = await derank(member, fullReason);
      if (member.isCommunicationDisabled()) await member.timeout(null).catch(() => {});
      return `${PUNISH_LABEL.derank} (${n} rôle(s) retiré(s))`;
    }
    if (p === "kick") await member.kick(fullReason);
    else await guild.bans.create(userId, { reason: fullReason });
    return PUNISH_LABEL[p];
  } catch (err) {
    return `Échec de la sanction : ${errorMessage(err).slice(0, 120)}`;
  }
}

export interface RaidReport {
  guild: Guild;
  module: AntiraidModuleId | "raidmode" | "createlimit";
  executorId: string | null;
  targetId?: string | null;
  action: string;
  punishment?: string;
  restored?: string | null;
  details?: Record<string, unknown>;
}

export async function report(kami: Kami, r: RaidReport): Promise<void> {
  const label = r.module in ANTIRAID_MODULES ? ANTIRAID_MODULES[r.module as AntiraidModuleId].label : r.module === "raidmode" ? "Mode raid" : "Âge minimum du compte";
  kami.db
    .insert(raidEvents)
    .values({
      guildId: r.guild.id,
      module: r.module,
      executorId: r.executorId,
      targetId: r.targetId ?? null,
      action: r.action,
      restored: !!r.restored,
      details: { punishment: r.punishment ?? null, restored: r.restored ?? null, ...r.details },
    })
    .run();
  const embed = kami.embeds
    .base(r.guild.id)
    .setColor(COLORS.raid)
    .setTitle(`🚨 Anti-raid : ${label}`)
    .setDescription(r.action)
    .addFields(
      { name: "Auteur", value: r.executorId ? `<@${r.executorId}> (\`${r.executorId}\`)` : "—", inline: true },
      { name: "Cible", value: r.targetId ? `\`${r.targetId}\`` : "—", inline: true },
      { name: "Sanction", value: r.punishment ?? "Aucune", inline: true },
    )
    .setTimestamp();
  if (r.restored) embed.addFields({ name: "Restauration", value: r.restored.slice(0, 1024) });
  await kami.logger.log({
    guildId: r.guild.id,
    category: "raid",
    event: r.module,
    summary: `${label} — ${r.action}${r.executorId ? ` (par <@${r.executorId}>)` : ""}${r.punishment ? ` → ${r.punishment}` : ""}`.slice(0, 1000),
    actorId: r.executorId,
    targetId: r.targetId ?? null,
    data: { punishment: r.punishment ?? null, restored: r.restored ?? null },
    embed,
  });
}
