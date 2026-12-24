import type { Message } from "discord.js";
import type { Kami } from "../../framework/kami";
import { canManageMember } from "../../framework/util";
import { conf, isExempt, moduleConf, punish, reachThreshold, report, windows } from "./common";
import { detectLink } from "./logic";

const SPAM_TIMEOUT_MS = 10 * 60_000;

async function purgeSpam(message: Message<true>, refs: string[]): Promise<number> {
  const byChannel = new Map<string, string[]>();
  for (const ref of refs) {
    const [channelId, messageId] = ref.split("/");
    if (!channelId || !messageId) continue;
    byChannel.set(channelId, [...(byChannel.get(channelId) ?? []), messageId]);
  }
  let deleted = 0;
  for (const [channelId, ids] of byChannel) {
    const channel = message.guild.channels.cache.get(channelId);
    if (!channel?.isTextBased() || !("bulkDelete" in channel)) continue;
    const res = await channel.bulkDelete(ids, true).catch(() => null);
    deleted += res?.size ?? 0;
  }
  return deleted;
}

export async function onMessage(kami: Kami, message: Message): Promise<void> {
  if (!message.inGuild() || message.author.bot || message.webhookId || !message.member) return;
  const guild = message.guild;
  const userId = message.author.id;
  const s = conf(kami, guild.id);
  const active = (id: Parameters<typeof moduleConf>[2]) => s.modules[id].enabled && !isExempt(kami, guild, userId, id);

  if (message.mentions.everyone && active("antieveryone")) {
    await message.delete().catch(() => {});
    const t = reachThreshold(kami, guild.id, "antieveryone", userId);
    const punishment = t.reached ? await punish(kami, guild, userId, "antieveryone", "mentions @everyone répétées") : `Aucune (${t.count}/${s.modules.antieveryone.limit})`;
    await report(kami, { guild, module: "antieveryone", executorId: userId, action: `Mention @everyone/@here dans <#${message.channelId}> (message supprimé)`, punishment });
    return;
  }

  const pinged = message.mentions.users.filter((u) => !u.bot && u.id !== userId).size;
  if (pinged >= s.modules.pingraid.limit && active("pingraid")) {
    await message.delete().catch(() => {});
    const punishment = await punish(kami, guild, userId, "pingraid", `${pinged} membres mentionnés`);
    await report(kami, { guild, module: "pingraid", executorId: userId, action: `${pinged} membres mentionnés dans <#${message.channelId}> (message supprimé)`, punishment });
    return;
  }

  const channelIds = [message.channelId, message.channel.isThread() ? message.channel.parentId : null].filter(Boolean) as string[];
  if (
    active("antilink") &&
    !channelIds.some((id) => s.antilinkIgnoredChannels.includes(id)) &&
    detectLink(message.content, s.antilinkType, s.antilinkAllowedDomains)
  ) {
    await message.delete().catch(() => {});
    const t = reachThreshold(kami, guild.id, "antilink", userId);
    if (t.reached) {
      const punishment = await punish(kami, guild, userId, "antilink", "liens répétés");
      await report(kami, { guild, module: "antilink", executorId: userId, action: `${t.count} lien(s) posté(s), dernier dans <#${message.channelId}>`, punishment });
    } else {
      await kami.logger.log({
        guildId: guild.id,
        category: "raid",
        event: "antilink_delete",
        summary: `Lien supprimé de <@${userId}> dans <#${message.channelId}> (${t.count}/${s.modules.antilink.limit})`,
        actorId: userId,
        channelId: message.channelId,
        silent: true,
      });
    }
    return;
  }

  if (active("antispam")) {
    const key = `${guild.id}:antispam:${userId}`;
    const n = windows.hit(key, s.modules.antispam.windowSec * 1000, 1, `${message.channelId}/${message.id}`);
    if (n >= s.modules.antispam.limit) {
      const refs = windows.refs(key);
      windows.reset(key);
      let punishment = "Aucune (hiérarchie)";
      if (canManageMember(message.member)) {
        punishment = await message.member
          .timeout(SPAM_TIMEOUT_MS, "Anti-raid Fucord : spam")
          .then(() => "Exclusion temporaire 10 min")
          .catch(() => "Échec de l'exclusion");
      }
      const deleted = await purgeSpam(message, refs);
      await report(kami, { guild, module: "antispam", executorId: userId, action: `${n} messages en ${s.modules.antispam.windowSec} s (${deleted} supprimé(s))`, punishment });
    }
  }
}
