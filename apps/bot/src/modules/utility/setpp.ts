import { PermLevel } from "@kami/core";
import { ChannelType, type Guild, type TextChannel } from "discord.js";
import type { Kami } from "../../framework/kami";
import type { Command } from "../../framework/types";
import { card, toV2 } from "../../ui/v2";

const lastPost = new Map<string, number>();

async function postRandomAvatar(kami: Kami, guild: Guild): Promise<boolean> {
  const conf = kami.settings.section(guild.id, "pfp");
  const channel = conf.channelId ? guild.channels.cache.get(conf.channelId) : null;
  if (!channel || channel.type !== ChannelType.GuildText) return false;
  const pool = guild.members.cache.filter((m) => (conf.includeBots || !m.user.bot) && m.id !== kami.client.user?.id);
  const member = pool.random();
  if (!member) return false;
  const view = card({
    accent: "community",
    icon: "image",
    eyebrow: "Portrait du serveur",
    title: member.displayName,
    description: `${member} · \`@${member.user.username}\``,
    images: [member.displayAvatarURL({ size: 1024 })],
    footer: kami.settings.section(guild.id, "general").footer,
  });
  await (channel as TextChannel).send({ ...toV2({ components: [view] }), allowedMentions: { parse: [] } });
  return true;
}

export function setppCommand(): Command {
  return {
    name: "setpp",
    description: "Publie régulièrement la photo de profil d'un membre au hasard dans un salon",
    category: "gestion",
    level: PermLevel.Owner,
    slash: { group: "util" },
    options: [
      { name: "salon", description: "Salon de publication (ou « off » en préfixe pour arrêter)", type: "channel", channelTypes: [ChannelType.GuildText] },
      { name: "intervalle", description: "Intervalle entre deux photos (ex : 30m, 2h)", type: "duration" },
      { name: "off", description: "Arrêter les publications", type: "boolean" },
    ],
    async run(ctx) {
      const raw = ctx.message?.content.toLowerCase() ?? "";
      if (ctx.boolean("off") || /\boff\b/.test(raw.split(/\s+/).slice(1).join(" "))) {
        ctx.kami.settings.patch(ctx.guild.id, "pfp", { enabled: false });
        return ctx.success("Publication des photos de profil arrêtée.");
      }
      const channel = ctx.channelArg("salon");
      if (!channel) {
        const conf = ctx.settings.pfp;
        return ctx.info(
          conf.enabled && conf.channelId
            ? `Photos de profil publiées dans <#${conf.channelId}> toutes les ${conf.intervalMin} min. \`${ctx.prefix}setpp off\` pour arrêter.`
            : `Désactivé. Utilisation : \`${ctx.prefix}setpp #salon [intervalle]\`.`,
        );
      }
      const ms = ctx.duration("intervalle");
      const intervalMin = ms ? Math.min(1440, Math.max(5, Math.round(ms / 60_000))) : ctx.settings.pfp.intervalMin;
      ctx.kami.settings.patch(ctx.guild.id, "pfp", { enabled: true, channelId: channel.id, intervalMin });
      lastPost.set(ctx.guild.id, Date.now());
      await postRandomAvatar(ctx.kami, ctx.guild);
      return ctx.success(`Une photo de profil sera publiée dans ${channel} toutes les ${intervalMin} min.`);
    },
  };
}

export function setupSetpp(kami: Kami): void {
  kami.scheduler.every("util-setpp", 60_000, async () => {
    const now = Date.now();
    for (const guild of kami.client.guilds.cache.values()) {
      const conf = kami.settings.section(guild.id, "pfp");
      if (!conf.enabled || !conf.channelId) continue;
      const last = lastPost.get(guild.id) ?? 0;
      if (now - last < conf.intervalMin * 60_000) continue;
      lastPost.set(guild.id, now);
      await postRandomAvatar(kami, guild).catch((err) => kami.log.warn({ err, guildId: guild.id }, "setpp : publication impossible"));
    }
  });
}
