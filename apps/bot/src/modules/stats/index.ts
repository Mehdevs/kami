import { PermLevel } from "@kami/core";
import { kv } from "@kami/core/db";
import { AttachmentBuilder, ChannelType, type Guild, type GuildTextBasedChannel, type Message, PermissionFlagsBits } from "discord.js";
import { eq } from "drizzle-orm";
import type { Kami } from "../../framework/kami";
import type { Command, KamiModule } from "../../framework/types";
import { formatVoice, type StatsData, statsCard } from "../../render/stats";
import { icon } from "../../ui/icons";
import { card, toV2 } from "../../ui/v2";
import { collectStats } from "./collect";

const REFRESH_MS = 10 * 60_000;
const FILE = "kami-stats.png";

interface DashboardRef {
  channelId: string;
  messageId: string;
}

const key = (guildId: string) => `stats:dashboard:${guildId}`;

function getRef(kami: Kami, guildId: string): DashboardRef | null {
  return (kami.db.select().from(kv).where(eq(kv.key, key(guildId))).get()?.value as DashboardRef | undefined) ?? null;
}

function setRef(kami: Kami, guildId: string, ref: DashboardRef | null): void {
  if (!ref) {
    kami.db.delete(kv).where(eq(kv.key, key(guildId))).run();
    return;
  }
  kami.db.insert(kv).values({ key: key(guildId), value: ref }).onConflictDoUpdate({ target: kv.key, set: { value: ref, updatedAt: Date.now() } }).run();
}

function trend(d: StatsData): string {
  const today = d.daily.at(-1)?.count ?? 0;
  const prev = d.daily.slice(0, -1);
  const avg = prev.length ? prev.reduce((a, b) => a + b.count, 0) / prev.length : 0;
  if (!avg) return today ? "première activité de la semaine" : "calme plat";
  const delta = Math.round(((today - avg) / avg) * 100);
  return delta >= 0 ? `+${delta} % par rapport à la moyenne` : `${delta} % par rapport à la moyenne`;
}

async function buildView(kami: Kami, guild: Guild, live: boolean) {
  const data = collectStats(kami, guild);
  const file = new AttachmentBuilder(await statsCard(data), { name: FILE });
  const view = card({
    accent: data.raidEvents7d > 0 ? "raid" : "info",
    icon: "chart",
    eyebrow: live ? "Tableau de bord · en direct" : "Statistiques",
    title: guild.name,
    description: `${icon("message")} **${data.messages24h}** messages aujourd'hui · ${trend(data)}\n${icon("voice")} **${formatVoice(data.voiceMinutes7d)}** en vocal sur 7 jours · ${icon(
      data.raidEvents7d ? "shieldAlert" : "shieldCheck",
    )} ${data.raidEvents7d ? `**${data.raidEvents7d}** alerte(s) raid` : "aucune alerte raid"}`,
    images: [`attachment://${FILE}`],
    footer: live ? `Actualisé toutes les 10 min · dernière mise à jour <t:${Math.floor(data.generatedAt / 1000)}:R>` : kami.settings.section(guild.id, "general").footer,
  });
  return { ...toV2({ components: [view] }), files: [file] };
}

function sendable(guild: Guild, channelId: string): GuildTextBasedChannel | null {
  const ch = guild.channels.cache.get(channelId);
  if (!ch?.isTextBased() || !("send" in ch)) return null;
  const me = guild.members.me;
  if (!me?.permissionsIn(ch.id).has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.AttachFiles])) return null;
  return ch as GuildTextBasedChannel;
}

/** Met à jour le message vivant ; le republie s'il a été supprimé. */
export async function refreshDashboard(kami: Kami, guild: Guild): Promise<Message | null> {
  const ref = getRef(kami, guild.id);
  if (!ref) return null;
  const channel = sendable(guild, ref.channelId);
  if (!channel) return null;
  const view = await buildView(kami, guild, true);
  const existing = await channel.messages.fetch(ref.messageId).catch(() => null);
  if (existing) return existing.edit({ ...view, attachments: [] });
  const msg = await channel.send(view);
  setRef(kami, guild.id, { channelId: channel.id, messageId: msg.id });
  return msg;
}

function statsCommand(): Command {
  return {
    name: "stats",
    aliases: ["statistiques"],
    description: "Tableau de bord du serveur : membres, messages, vocal, modération sur 7 jours",
    category: "utilitaire",
    level: PermLevel.Admin,
    slash: { group: "util" },
    cooldownMs: 10_000,
    async run(ctx) {
      await ctx.defer();
      const view = await buildView(ctx.kami, ctx.guild, false);
      return ctx.reply({ components: view.components, files: view.files });
    },
  };
}

function dashboardCommand(): Command {
  return {
    name: "dashboard",
    aliases: ["tableau"],
    description: "Publie un tableau de bord vivant dans un salon (mis à jour toutes les 10 min) ou l'arrête",
    category: "utilitaire",
    level: PermLevel.BotOwner,
    slash: { group: "util" },
    options: [
      { name: "salon", description: "Salon où publier le tableau de bord", type: "channel", channelTypes: [ChannelType.GuildText, ChannelType.GuildAnnouncement] },
      { name: "off", description: "Arrêter et supprimer le tableau de bord", type: "boolean" },
    ],
    async run(ctx) {
      const raw = ctx.message?.content.trim().split(/\s+/).slice(1).join(" ").toLowerCase() ?? "";
      const ref = getRef(ctx.kami, ctx.guild.id);
      if (ctx.boolean("off") === true || /^off\b/.test(raw)) {
        if (!ref) return ctx.info("Aucun tableau de bord actif sur ce serveur.");
        const ch = ctx.guild.channels.cache.get(ref.channelId);
        if (ch?.isTextBased()) await ch.messages.delete(ref.messageId).catch(() => {});
        setRef(ctx.kami, ctx.guild.id, null);
        return ctx.success("Tableau de bord arrêté.");
      }
      const target = ctx.channelArg("salon");
      if (!target) {
        return ctx.info(
          ref
            ? `Tableau de bord actif dans <#${ref.channelId}> · [voir](https://discord.com/channels/${ctx.guild.id}/${ref.channelId}/${ref.messageId}). \`${ctx.prefix}dashboard off\` pour l'arrêter.`
            : `Aucun tableau de bord. Utilisation : \`${ctx.prefix}dashboard #salon\`.`,
        );
      }
      const channel = sendable(ctx.guild, target.id);
      if (!channel) return ctx.error(`Je ne peux pas publier d'images dans ${target}.`);
      await ctx.defer();
      if (ref && ref.channelId !== channel.id) {
        const old = ctx.guild.channels.cache.get(ref.channelId);
        if (old?.isTextBased()) await old.messages.delete(ref.messageId).catch(() => {});
      }
      const msg = await channel.send(await buildView(ctx.kami, ctx.guild, true));
      setRef(ctx.kami, ctx.guild.id, { channelId: channel.id, messageId: msg.id });
      return ctx.success(`Tableau de bord publié dans ${channel} · actualisé toutes les 10 min.`);
    },
  };
}

export const statsModule: KamiModule = {
  name: "stats",
  commands: [statsCommand(), dashboardCommand()],
  setup(kami) {
    kami.scheduler.every("stats-dashboard", REFRESH_MS, async () => {
      for (const guild of kami.client.guilds.cache.values()) {
        if (!getRef(kami, guild.id)) continue;
        await refreshDashboard(kami, guild).catch((err) => kami.log.warn({ err, guildId: guild.id }, "Tableau de bord : mise à jour impossible"));
      }
    });
  },
};
