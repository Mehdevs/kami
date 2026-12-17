import { formatDuration } from "@kami/core";
import type { SanctionType, sanctions } from "@kami/core/db";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, type EmbedBuilder, type Guild, type User } from "discord.js";
import type { Kami } from "../../framework/kami";
import { ts } from "../../framework/util";
import { icon, iconEmoji, type IconName } from "../../ui/icons";
import { ACCENT } from "../../ui/theme";
import { card, type Row } from "../../ui/v2";

type SanctionRow = typeof sanctions.$inferSelect;

export const TYPE_META: Record<SanctionType, { icon: IconName; accent: number }> = {
  warn: { icon: "warn", accent: ACCENT.warn },
  timeout: { icon: "timer", accent: ACCENT.warn },
  mute: { icon: "lock", accent: ACCENT.warn },
  unmute: { icon: "unlock", accent: ACCENT.success },
  kick: { icon: "leave", accent: ACCENT.error },
  ban: { icon: "ban", accent: ACCENT.error },
  tempban: { icon: "ban", accent: ACCENT.error },
  unban: { icon: "door", accent: ACCENT.success },
  derank: { icon: "userMinus", accent: ACCENT.moderation },
  blacklist: { icon: "ban", accent: ACCENT.raid },
};

const SOURCE_LABEL: Record<string, string> = {
  command: "Commande",
  dashboard: "Dashboard",
  antiraid: "Anti-raid",
  automod: "AutoMod",
  "auto-warn": "Palier de warns",
  manual: "Manuel",
};

/** Fiche de sanction : la même carte sert pour la réponse à la commande et pour le salon de logs. */
export function caseEmbed(
  kami: Kami,
  guildId: string,
  row: SanctionRow,
  labels: Record<SanctionType, string>,
  user: User | null,
  extra: { note?: string; detail?: string } = {},
): EmbedBuilder {
  const meta = TYPE_META[row.type];
  const embed = kami.embeds
    .base(guildId)
    .setColor(meta.accent)
    .setAuthor({ name: `Cas #${row.id} · Modération` })
    .setTitle(`${icon(meta.icon)} ${labels[row.type]}`)
    .setDescription(`<@${row.userId}>${user ? ` · **${user.tag}**` : ""}\n-# ID ${row.userId}`)
    .addFields(
      { name: "Modérateur", value: row.source === "dashboard" ? `Dashboard · <@${row.moderatorId}>` : `<@${row.moderatorId}>`, inline: true },
      { name: "Source", value: SOURCE_LABEL[row.source] ?? row.source, inline: true },
    )
    .setTimestamp(row.createdAt);
  if (row.durationMs) embed.addFields({ name: "Durée", value: formatDuration(row.durationMs), inline: true });
  if (row.expiresAt) embed.addFields({ name: "Fin", value: `${ts(row.expiresAt, "f")} · ${ts(row.expiresAt, "R")}`, inline: true });
  embed.addFields({ name: "Raison", value: `> ${(row.reason ?? "Aucune raison").replace(/\n/g, "\n> ")}` });
  if (extra.note) embed.addFields({ name: "Note", value: extra.note.slice(0, 1024) });
  if (extra.detail) embed.addFields({ name: "Palier automatique", value: extra.detail.slice(0, 1024) });
  if (user) embed.setThumbnail(user.displayAvatarURL({ size: 256 }));
  return embed;
}

/** Message privé envoyé au membre sanctionné. */
export function dmEmbed(kami: Kami, guild: Guild, type: SanctionType, label: string, reason: string | null | undefined, durationMs?: number | null): EmbedBuilder {
  const meta = TYPE_META[type];
  const embed = kami.embeds
    .base(guild.id)
    .setColor(meta.accent)
    .setAuthor({ name: guild.name })
    .setTitle(`${icon(meta.icon)} ${label}`)
    .setDescription(`Une sanction t'a été appliquée sur **${guild.name}**.`)
    .addFields({ name: "Raison", value: `> ${reason?.trim() || "Aucune raison"}` });
  if (durationMs) embed.addFields({ name: "Durée", value: formatDuration(durationMs), inline: true }, { name: "Fin", value: ts(Date.now() + durationMs, "R"), inline: true });
  const iconUrl = guild.iconURL({ size: 256 });
  if (iconUrl) embed.setThumbnail(iconUrl);
  return embed;
}

/** Ligne de navigation ◀ page ▶ avec les icônes de Kami. */
export function pagerRow(prevId: string, nextId: string, page: number, pages: number): Row {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(prevId).setEmoji(iconEmoji("prev")).setStyle(ButtonStyle.Secondary).setDisabled(page <= 0),
    new ButtonBuilder().setCustomId(`${nextId}:noop`).setLabel(`${page + 1} / ${pages}`).setStyle(ButtonStyle.Secondary).setDisabled(true),
    new ButtonBuilder().setCustomId(nextId).setEmoji(iconEmoji("next")).setStyle(ButtonStyle.Secondary).setDisabled(page >= pages - 1),
  ) as Row;
}

/** Carte de confirmation d'une action destructrice. */
export function confirmCard(title: string, text: string, row: Row, footer?: string) {
  return card({ accent: "warn", icon: "warn", eyebrow: "Confirmation requise", title, description: text, rows: [row], footer });
}

export function progressCard(title: string, done: number, total: number, iconName: IconName = "refresh") {
  const ratio = total ? done / total : 1;
  const full = Math.round(ratio * 14);
  return card({ accent: "info", icon: iconName, title, description: `\`${"▰".repeat(full)}${"▱".repeat(14 - full)}\` **${done}** / ${total}` });
}
