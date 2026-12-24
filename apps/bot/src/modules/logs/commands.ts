import { LOG_CATEGORIES, LOG_CATEGORY_LABELS, type LogCategory, PermLevel } from "@kami/core";
import { logs } from "@kami/core/db";
import {
  ActionRowBuilder,
  ButtonBuilder,
  type ButtonInteraction,
  ButtonStyle,
  ChannelType,
  type Guild,
  MessageFlags,
  type OverwriteResolvable,
  PermissionFlagsBits,
} from "discord.js";
import { and, count, desc, eq, or } from "drizzle-orm";
import { cid } from "../../framework/components";
import type { Kami } from "../../framework/kami";
import type { Command, CommandOption } from "../../framework/types";
import { ts } from "../../framework/util";
import { clip } from "./diff";
import { CATEGORY_COLORS } from "./shared";

const PAGE_SIZE = 15;
const AUTO_CATEGORY_NAME = "📜 Logs";
const AUTO_SKIP: LogCategory[] = ["dashboard"];

const categoryOption = (required: boolean): CommandOption => ({
  name: "categorie",
  description: "Catégorie de logs",
  type: "string",
  required,
  choices: LOG_CATEGORIES.map((c) => ({ name: LOG_CATEGORY_LABELS[c], value: c })),
});

function configEmbed(kami: Kami, guild: Guild) {
  const conf = kami.settings.section(guild.id, "logs");
  const lines = LOG_CATEGORIES.map((c) => `**${LOG_CATEGORY_LABELS[c]}** — ${conf.channels[c] ? `<#${conf.channels[c]}>` : "❌"}`);
  return kami.embeds
    .base(guild.id)
    .setTitle("📜 Configuration des logs")
    .setDescription(`${conf.enabled ? "🟢 Logs activés" : "🔴 Logs désactivés"}\n\n${lines.join("\n")}`)
    .addFields(
      { name: "Salons ignorés", value: conf.ignoredChannels.map((id) => `<#${id}>`).join(" ") || "*aucun*" },
      { name: "Bots ignorés", value: conf.ignoreBots ? "Oui" : "Non", inline: true },
      { name: "Archivage des pièces jointes", value: conf.archiveAttachments ? `Oui (≤ ${conf.maxAttachmentMb} Mo)` : "Non", inline: true },
      { name: "Conservation", value: `${conf.retentionDays} j (logs) • ${conf.messageCacheDays} j (messages)`, inline: true },
    );
}

export function searchPage(kami: Kami, guildId: string, invokerId: string, userId: string, category: LogCategory | "all", page: number) {
  const where = and(
    eq(logs.guildId, guildId),
    or(eq(logs.actorId, userId), eq(logs.targetId, userId)),
    category === "all" ? undefined : eq(logs.category, category),
  );
  const total = kami.db.select({ n: count() }).from(logs).where(where).get()?.n ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const current = Math.min(Math.max(0, page), pages - 1);
  const rows = kami.db.select().from(logs).where(where).orderBy(desc(logs.createdAt)).limit(PAGE_SIZE).offset(current * PAGE_SIZE).all();
  const lines = rows.map((r) => `${ts(r.createdAt, "f")} \`${r.category}\` ${clip(r.summary, 180)}`);
  const embed = kami.embeds
    .base(guildId)
    .setColor(category === "all" ? CATEGORY_COLORS.bot : CATEGORY_COLORS[category])
    .setTitle(`🔎 Logs de ${userId}`)
    .setDescription(`<@${userId}>${category === "all" ? "" : ` — ${LOG_CATEGORY_LABELS[category]}`}\n\n${clip(lines.join("\n") || "*Aucune entrée.*", 4000)}`)
    .setFooter({ text: `Page ${current + 1}/${pages} • ${total} entrée(s)` });
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(cid("logs", "search", invokerId, userId, category, current - 1)).setLabel("◀").setStyle(ButtonStyle.Secondary).setDisabled(current === 0),
    new ButtonBuilder().setCustomId(cid("logs", "search", invokerId, userId, category, current + 1)).setLabel("▶").setStyle(ButtonStyle.Secondary).setDisabled(current >= pages - 1),
  );
  return { embeds: [embed], components: pages > 1 ? [row] : [] };
}

export async function onLogsButton(interaction: ButtonInteraction<"cached">, args: string[], kami: Kami): Promise<void> {
  const [action, invokerId, userId, category, page] = args;
  if (action !== "search" || !userId) return;
  if (interaction.user.id !== invokerId) {
    await interaction.reply({ content: "Seul l'auteur de la recherche peut changer de page.", flags: MessageFlags.Ephemeral });
    return;
  }
  await interaction.update(searchPage(kami, interaction.guildId, invokerId!, userId, (category as LogCategory | "all") ?? "all", Number(page) || 0));
}

export async function autoSetup(kami: Kami, guild: Guild): Promise<{ created: number; reused: number }> {
  const me = guild.members.me!;
  const viewerRoles = kami.perms
    .permRolesOf(guild.id)
    .filter((p) => p.perm === "admin" || p.perm === "owner")
    .map((p) => p.roleId)
    .filter((id, i, all) => all.indexOf(id) === i && guild.roles.cache.has(id));
  const overwrites: OverwriteResolvable[] = [
    { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
    {
      id: me.id,
      allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.ReadMessageHistory],
    },
    ...viewerRoles.map((id) => ({ id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory], deny: [PermissionFlagsBits.SendMessages] })),
  ];
  let parent = guild.channels.cache.find((c) => c.type === ChannelType.GuildCategory && c.name === AUTO_CATEGORY_NAME);
  if (!parent) parent = await guild.channels.create({ name: AUTO_CATEGORY_NAME, type: ChannelType.GuildCategory, permissionOverwrites: overwrites, reason: "Fucord : logs auto" });
  let created = 0;
  let reused = 0;
  const channels: Partial<Record<LogCategory, string>> = {};
  for (const category of LOG_CATEGORIES) {
    if (AUTO_SKIP.includes(category)) continue;
    const name = `logs-${category}`;
    let channel = guild.channels.cache.find((c) => c.parentId === parent.id && c.name === name && c.type === ChannelType.GuildText);
    if (channel) reused++;
    else {
      channel = await guild.channels.create({
        name,
        type: ChannelType.GuildText,
        parent: parent.id,
        topic: `Logs Fucord : ${LOG_CATEGORY_LABELS[category]}`,
        permissionOverwrites: overwrites,
        reason: "Fucord : logs auto",
      });
      created++;
    }
    channels[category] = channel.id;
  }
  kami.settings.patch(guild.id, "logs", { enabled: true, channels });
  return { created, reused };
}

export function logsCommand(): Command {
  return {
    name: "logs",
    description: "Configure les salons de logs et recherche dans l'historique",
    category: "logs",
    level: PermLevel.Owner,
    defaultSubcommand: "config",
    subcommands: [
      {
        name: "config",
        description: "Affiche la configuration des logs",
        async run(ctx) {
          return ctx.reply({ embeds: [configEmbed(ctx.kami, ctx.guild)] });
        },
      },
      {
        name: "set",
        description: "Définit le salon d'une catégorie de logs",
        options: [categoryOption(true), { name: "salon", description: "Salon de logs", type: "channel", required: true, channelTypes: [ChannelType.GuildText] }],
        async run(ctx) {
          const category = ctx.string("categorie") as LogCategory;
          const channel = ctx.channelArg("salon")!;
          const perms = ctx.guild.members.me?.permissionsIn(channel.id);
          if (!perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
            return ctx.error(`Je ne peux pas envoyer d'embeds dans ${channel}.`);
          }
          ctx.kami.settings.patch(ctx.guild.id, "logs", { channels: { [category]: channel.id } });
          return ctx.success(`Logs **${LOG_CATEGORY_LABELS[category]}** → ${channel}`);
        },
      },
      {
        name: "off",
        description: "Désactive l'envoi d'une catégorie de logs (toujours enregistrée en base)",
        options: [categoryOption(true)],
        async run(ctx) {
          const category = ctx.string("categorie") as LogCategory;
          ctx.kami.settings.patch(ctx.guild.id, "logs", { channels: { [category]: null } });
          return ctx.success(`Logs **${LOG_CATEGORY_LABELS[category]}** désactivés dans Discord.`);
        },
      },
      {
        name: "auto",
        description: "Crée une catégorie privée « 📜 Logs » avec un salon par type de log",
        async run(ctx) {
          if (!ctx.guild.members.me?.permissions.has(PermissionFlagsBits.ManageChannels)) return ctx.error("Il me faut la permission **Gérer les salons**.");
          await ctx.defer();
          const { created, reused } = await autoSetup(ctx.kami, ctx.guild);
          return ctx.success(`Logs configurés : ${created} salon(s) créé(s), ${reused} réutilisé(s). Visibles uniquement par les rôles ayant la permission bot **admin** ou **owner**.`);
        },
      },
      {
        name: "ignore",
        description: "Ignore un salon (aucun log ni cache de messages)",
        options: [{ name: "salon", description: "Salon ou catégorie", type: "channel", required: true }],
        async run(ctx) {
          const channel = ctx.channelArg("salon")!;
          const current = ctx.kami.settings.section(ctx.guild.id, "logs").ignoredChannels;
          if (current.includes(channel.id)) return ctx.error(`${channel} est déjà ignoré.`);
          ctx.kami.settings.patch(ctx.guild.id, "logs", { ignoredChannels: [...current, channel.id] });
          return ctx.success(`${channel} est désormais ignoré par les logs.`);
        },
      },
      {
        name: "unignore",
        description: "Ne plus ignorer un salon",
        options: [{ name: "salon", description: "Salon ou catégorie", type: "channel", required: true }],
        async run(ctx) {
          const channel = ctx.channelArg("salon")!;
          const current = ctx.kami.settings.section(ctx.guild.id, "logs").ignoredChannels;
          if (!current.includes(channel.id)) return ctx.error(`${channel} n'est pas ignoré.`);
          ctx.kami.settings.patch(ctx.guild.id, "logs", { ignoredChannels: current.filter((id) => id !== channel.id) });
          return ctx.success(`${channel} n'est plus ignoré.`);
        },
      },
      {
        name: "search",
        description: "Historique des logs d'un membre (auteur ou cible)",
        level: PermLevel.Admin,
        options: [{ name: "utilisateur", description: "Membre ou ID", type: "user", required: true }, categoryOption(false)],
        async run(ctx) {
          const user = ctx.userArg("utilisateur")!;
          const category = (ctx.string("categorie") as LogCategory | null) ?? "all";
          const page = searchPage(ctx.kami, ctx.guild.id, ctx.user.id, user.id, category, 0);
          page.embeds[0]!.setTitle(`🔎 Logs de ${user.tag}`);
          return ctx.reply({ ...page, ephemeral: true });
        },
      },
    ],
  };
}
