import { PermLevel } from "@kami/core";
import {
  ActionRowBuilder,
  ButtonBuilder,
  type ButtonInteraction,
  ButtonStyle,
  type CategoryChannel,
  ChannelType,
  type Guild,
  type GuildMember,
  MessageFlags,
  PermissionFlagsBits,
  type Role,
  type TextChannel,
  type User,
} from "discord.js";
import { cid } from "../../framework/components";
import type { Kami } from "../../framework/kami";
import type { Command, KamiModule } from "../../framework/types";
import { premiumPaymentLines } from "../premium";
import { type IconName } from "../../ui/icons";
import { card, note, text, v2 } from "../../ui/v2";

const CATEGORY_NAME = "🎫 TICKETS";
const STAFF_ROLE = "staff";
const EPHEMERAL = MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral;
const V2 = MessageFlags.IsComponentsV2;
const TICKET_PERMS = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.ReadMessageHistory,
  PermissionFlagsBits.AttachFiles,
  PermissionFlagsBits.EmbedLinks,
];

type TicketType = "aide" | "bug" | "premium" | "autre";
const TYPES: Record<TicketType, { label: string; icon: IconName; emoji: string; blurb: string }> = {
  aide: { label: "Support", icon: "help", emoji: "🛟", blurb: "Aide pour installer ou utiliser Fucord." },
  bug: { label: "Bug", icon: "bug", emoji: "🐞", blurb: "Signaler un bug ou un plantage." },
  premium: { label: "Premium", icon: "crown", emoji: "💎", blurb: "Achat, activation ou souci de premium." },
  autre: { label: "Autre", icon: "message", emoji: "✉️", blurb: "Toute autre demande aux devs." },
};
const KEYS = Object.keys(TYPES) as TicketType[];

function staffRole(guild: Guild): Role | undefined {
  return guild.roles.cache.find((r) => r.name.toLowerCase() === STAFF_ROLE);
}

function logChannel(guild: Guild): TextChannel | undefined {
  return guild.channels.cache.find((c): c is TextChannel => c.type === ChannelType.GuildText && /logs/i.test(c.name));
}

async function ticketCategory(guild: Guild): Promise<CategoryChannel> {
  const existing = guild.channels.cache.find((c): c is CategoryChannel => c.type === ChannelType.GuildCategory && c.name === CATEGORY_NAME);
  return existing ?? guild.channels.create({ name: CATEGORY_NAME, type: ChannelType.GuildCategory });
}

function existingTicket(guild: Guild, categoryId: string, userId: string): TextChannel | undefined {
  return guild.channels.cache.find(
    (c): c is TextChannel => c.type === ChannelType.GuildText && c.parentId === categoryId && (c.topic ?? "").includes(`owner:${userId}`),
  );
}

function isTicket(channel: { topic?: string | null }): boolean {
  return (channel.topic ?? "").includes("owner:");
}

function topicValue(topic: string | null, key: string): string | undefined {
  return (topic ?? "")
    .split("|")
    .map((p) => p.split(":"))
    .find((p) => p[0] === key)?.[1];
}

function panelCard(footer?: string) {
  const buttons = KEYS.map((k) =>
    new ButtonBuilder().setCustomId(cid("tk", "open", k)).setLabel(TYPES[k].label).setStyle(ButtonStyle.Secondary).setEmoji(TYPES[k].emoji),
  );
  return card({
    accent: "kami",
    icon: "ticket",
    eyebrow: "Support Fucord",
    title: "Ouvrir un ticket",
    description: "C'est la **seule** voie pour joindre les développeurs : support, bug, premium ou autre demande.",
    body: [
      KEYS.map((k) => `${TYPES[k].emoji} **${TYPES[k].label}** — ${TYPES[k].blurb}`).join("\n"),
      "-# Choisis une catégorie. Un salon privé sera créé rien que pour toi.",
    ],
    rows: [new ActionRowBuilder<ButtonBuilder>().addComponents(...buttons)],
    footer,
  });
}

async function openTicket(interaction: ButtonInteraction<"cached">, key: TicketType, kami: Kami): Promise<void> {
  const type = TYPES[key] ?? TYPES.autre;
  const { guild, member } = interaction;
  const category = await ticketCategory(guild);
  const already = existingTicket(guild, category.id, member.id);
  if (already) {
    await interaction.reply({ components: [note("info", `Tu as déjà un ticket ouvert : ${already}.`)], flags: EPHEMERAL });
    return;
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const staff = staffRole(guild);
  const overwrites = [
    { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
    { id: member.id, allow: TICKET_PERMS },
  ];
  if (staff) overwrites.push({ id: staff.id, allow: TICKET_PERMS });
  const channel = await guild.channels.create({
    name: `🎫・${member.user.username}`.slice(0, 90),
    type: ChannelType.GuildText,
    parent: category.id,
    topic: `owner:${member.id}|type:${key}`,
    permissionOverwrites: overwrites,
  });
  const closeRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(cid("tk", "close")).setLabel("Fermer le ticket").setStyle(ButtonStyle.Danger).setEmoji("🔒"),
  );
  const body = ["Décris ta demande en détail, le staff te répond ici."];
  if (key === "premium") {
    const pay = premiumPaymentLines(kami);
    body.push(pay.length ? `**Paiement**\n${pay.join("\n")}\n-# Joins une preuve (capture ou txid), ton rôle sera attribué ensuite.` : "-# Aucun moyen de paiement configuré — préviens un admin.");
  }
  body.push("-# Quand c'est réglé, clique sur **Fermer le ticket**.");
  await channel.send({
    ...v2(
      text(`${member}${staff ? ` · ${staff}` : ""}`),
      card({
        accent: "kami",
        icon: type.icon,
        eyebrow: `Ticket · ${type.label}`,
        title: `Bonjour ${member.user.username}`,
        description: type.blurb,
        body,
        rows: [closeRow],
      }),
    ),
    allowedMentions: { users: [member.id], roles: staff ? [staff.id] : [] },
  });
  await interaction.editReply({ components: [note("success", `Ton ticket est ouvert : ${channel}.`)], flags: V2 });
}

async function confirmClose(interaction: ButtonInteraction<"cached">): Promise<void> {
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(cid("tk", "confirm")).setLabel("Confirmer").setStyle(ButtonStyle.Danger).setEmoji("🔒"),
    new ButtonBuilder().setCustomId(cid("tk", "cancel")).setLabel("Annuler").setStyle(ButtonStyle.Secondary),
  );
  await interaction.reply({
    components: [card({ accent: "warn", icon: "lock", title: "Fermer ce ticket ?", body: ["Le salon sera supprimé définitivement."], rows: [row] })],
    flags: V2,
  });
}

async function logClose(guild: Guild, channel: TextChannel, closer: User): Promise<void> {
  const log = logChannel(guild);
  if (!log) return;
  const owner = topicValue(channel.topic, "owner");
  const type = topicValue(channel.topic, "type") as TicketType | undefined;
  await log
    .send(
      v2(
        card({
          accent: "logs",
          icon: "ticket",
          eyebrow: "Ticket fermé",
          title: `#${channel.name}`,
          fields: [
            { name: "Ouvert par", value: owner ? `<@${owner}>` : "—", inline: true },
            { name: "Catégorie", value: (type && TYPES[type]?.label) ?? type ?? "—", inline: true },
            { name: "Fermé par", value: `${closer}`, inline: true },
          ],
          timestamp: true,
        }),
      ),
    )
    .catch(() => {});
}

async function doClose(interaction: ButtonInteraction<"cached">): Promise<void> {
  const channel = interaction.channel;
  if (!channel || channel.type !== ChannelType.GuildText || !isTicket(channel)) {
    await interaction.reply({ components: [note("error", "Ce n'est pas un salon de ticket.")], flags: EPHEMERAL });
    return;
  }
  await logClose(interaction.guild, channel, interaction.user);
  await interaction.reply({ components: [note("info", "Fermeture du ticket…")], flags: V2 });
  setTimeout(() => void channel.delete("Ticket fermé").catch(() => {}), 4000);
}

async function onComponent(interaction: ButtonInteraction<"cached">, args: string[], kami: Kami): Promise<void> {
  const [action, key] = args;
  if (action === "open") return openTicket(interaction, (KEYS.includes(key as TicketType) ? key : "autre") as TicketType, kami);
  if (action === "close") return confirmClose(interaction);
  if (action === "confirm") return doClose(interaction);
  if (action === "cancel") {
    await interaction.update({ components: [note("info", "Fermeture annulée.")], flags: V2 });
  }
}

function ticketCommand(): Command {
  return {
    name: "ticket",
    aliases: ["tickets"],
    description: "Système de tickets de support",
    category: "communaute",
    level: PermLevel.Admin,
    slash: { group: "community" },
    subcommands: [
      {
        name: "panel",
        description: "Publie le panneau d'ouverture de ticket",
        options: [{ name: "salon", description: "Salon (par défaut : ici)", type: "channel", channelTypes: [ChannelType.GuildText] }],
        async run(ctx) {
          const target = ctx.channelArg("salon");
          if (target && target.type !== ChannelType.GuildText) return ctx.error("Choisis un salon textuel.");
          const channel = (target as TextChannel | null) ?? ctx.channel;
          await channel.send(v2(panelCard(ctx.settings.general.footer)));
          return ctx.success(`Panneau de tickets publié dans ${channel}.`, true);
        },
      },
      {
        name: "close",
        description: "Ferme le ticket courant",
        async run(ctx) {
          if (ctx.channel.type !== ChannelType.GuildText || !isTicket(ctx.channel)) return ctx.error("À utiliser dans un salon de ticket.");
          const channel = ctx.channel;
          await logClose(ctx.guild, channel, ctx.user);
          await ctx.success("Fermeture du ticket…");
          setTimeout(() => void channel.delete("Ticket fermé").catch(() => {}), 3000);
          return null;
        },
      },
      {
        name: "add",
        description: "Ajoute un membre au ticket courant",
        options: [{ name: "membre", description: "Membre à ajouter", type: "member", required: true }],
        async run(ctx) {
          if (ctx.channel.type !== ChannelType.GuildText || !isTicket(ctx.channel)) return ctx.error("À utiliser dans un salon de ticket.");
          const m = ctx.memberArg("membre") as GuildMember | null;
          if (!m) return ctx.error("Membre introuvable.");
          await ctx.channel.permissionOverwrites.edit(m.id, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true });
          return ctx.success(`${m} ajouté au ticket.`);
        },
      },
    ],
  };
}

export const ticketsModule: KamiModule = {
  name: "tickets",
  commands: [ticketCommand()],
  setup(kami: Kami) {
    kami.components.register("tk", (interaction, args) => {
      if (!interaction.isButton() || !interaction.inCachedGuild()) return Promise.resolve();
      return onComponent(interaction, args, kami);
    });
  },
};
