import { PermLevel } from "@kami/core";
import { stickyState } from "@kami/core/db";
import { ActivityType, ChannelType, type Guild, type GuildMember, type Message, type Presence } from "discord.js";
import { eq } from "drizzle-orm";
import type { Kami } from "../../framework/kami";
import type { Command } from "../../framework/types";
import { icon } from "../../ui/icons";
import { card } from "../../ui/v2";
import { isEmoji } from "./logic";
import { assignableRoleError, canAssign, onOff, roleMention, sendableChannel, v2Message } from "./shared";

function customStatus(presence: Presence | null | undefined): string {
  return presence?.activities.find((a) => a.type === ActivityType.Custom)?.state ?? "";
}

async function syncSoutien(kami: Kami, member: GuildMember, presence: Presence | null | undefined): Promise<void> {
  const s = kami.settings.section(member.guild.id, "soutien");
  if (!s.enabled || !s.text || !s.roleId || member.user.bot) return;
  const role = member.guild.roles.cache.get(s.roleId);
  if (!role || !canAssign(role)) return;
  const matches = customStatus(presence).toLowerCase().includes(s.text.toLowerCase());
  const has = member.roles.cache.has(role.id);
  if (matches && !has) await member.roles.add(role, "Soutien : statut personnalisé").catch(() => {});
  else if (!matches && has && presence?.status !== "offline" && presence !== null) await member.roles.remove(role, "Soutien : statut retiré").catch(() => {});
}

export async function onSoutienPresence(kami: Kami, presence: Presence): Promise<void> {
  if (!presence.member || !presence.guild) return;
  await syncSoutien(kami, presence.member, presence);
}

export async function soutienSweep(kami: Kami): Promise<void> {
  for (const guild of kami.client.guilds.cache.values()) {
    const s = kami.settings.section(guild.id, "soutien");
    if (!s.enabled || !s.text || !s.roleId) continue;
    for (const presence of guild.presences.cache.values()) {
      if (presence.member) await syncSoutien(kami, presence.member, presence);
    }
  }
}

export function soutienCommand(): Command {
  return {
    name: "soutien",
    description: "Rôle automatique pour les membres affichant un texte dans leur statut",
    category: "communaute",
    level: PermLevel.Owner,
    slash: { group: "community" },
    defaultSubcommand: "text",
    subcommands: [
      {
        name: "text",
        description: "Texte à rechercher dans le statut (active le module)",
        options: [{ name: "texte", description: "Texte, ex : discord.gg/monserveur", type: "string", rest: true }],
        async run(ctx) {
          const text = ctx.string("texte");
          const s = ctx.kami.settings.section(ctx.guild.id, "soutien");
          if (!text) {
            return ctx.cards({
              icon: "heart",
              eyebrow: "Configuration",
              title: "Soutien",
              description: `${onOff(s.enabled)} · un rôle pour les membres qui affichent le serveur dans leur statut`,
              fields: [
                { name: "Texte recherché", value: s.text ? `\`${s.text}\`` : "*non défini*", inline: true },
                { name: "Rôle", value: roleMention(s.roleId), inline: true },
              ],
            });
          }
          ctx.kami.settings.patch(ctx.guild.id, "soutien", { text: text.slice(0, 128), enabled: !!s.roleId });
          return ctx.success(`Texte recherché : \`${text.slice(0, 128)}\`.${s.roleId ? " Module actif." : ` Définis maintenant le rôle : \`${ctx.prefix}soutien role @rôle\`.`}`);
        },
      },
      {
        name: "role",
        description: "Rôle attribué",
        options: [{ name: "role", description: "Rôle", type: "role", required: true }],
        async run(ctx) {
          const role = ctx.role("role")!;
          const err = assignableRoleError(ctx.guild, role);
          if (err) return ctx.error(err);
          const s = ctx.kami.settings.section(ctx.guild.id, "soutien");
          ctx.kami.settings.patch(ctx.guild.id, "soutien", { roleId: role.id, enabled: !!s.text });
          return ctx.success(`Rôle de soutien : ${role}.`);
        },
      },
      {
        name: "off",
        description: "Désactive le module",
        async run(ctx) {
          ctx.kami.settings.patch(ctx.guild.id, "soutien", { enabled: false });
          return ctx.success("Soutien désactivé.");
        },
      },
    ],
  };
}

export async function onAutoreact(kami: Kami, message: Message<true>): Promise<void> {
  if (message.author.id === kami.client.user?.id) return;
  const rule = kami.settings.section(message.guildId, "autoreact").items.find((i) => i.channelId === message.channelId);
  if (!rule) return;
  for (const emoji of rule.emojis) await message.react(emoji).catch(() => {});
}

export function autoreactCommand(): Command {
  return {
    name: "autoreact",
    description: "Réactions automatiques sur chaque message d'un salon",
    category: "communaute",
    level: PermLevel.Owner,
    slash: { group: "community" },
    defaultSubcommand: "list",
    subcommands: [
      {
        name: "add",
        description: "Définit les réactions d'un salon",
        options: [
          { name: "salon", description: "Salon", type: "channel", required: true },
          { name: "emojis", description: "Emojis séparés par des espaces", type: "string", required: true, rest: true },
        ],
        async run(ctx) {
          const ch = ctx.channelArg("salon")!;
          const tokens = ctx.string("emojis")!.split(/\s+/).filter(Boolean);
          const invalid = tokens.filter((t) => !isEmoji(t));
          if (invalid.length) return ctx.error(`Emoji(s) invalide(s) : ${invalid.join(" ")}`);
          const emojis = [...new Set(tokens)].slice(0, 20);
          const items = ctx.kami.settings.section(ctx.guild.id, "autoreact").items.filter((i) => i.channelId !== ch.id);
          ctx.kami.settings.patch(ctx.guild.id, "autoreact", { items: [...items, { channelId: ch.id, emojis }] });
          return ctx.success(`Réactions automatiques dans ${ch} : ${emojis.join(" ")}`);
        },
      },
      {
        name: "remove",
        description: "Retire les réactions automatiques d'un salon",
        options: [{ name: "salon", description: "Salon", type: "channel", required: true }],
        async run(ctx) {
          const ch = ctx.channelArg("salon")!;
          const items = ctx.kami.settings.section(ctx.guild.id, "autoreact").items;
          if (!items.some((i) => i.channelId === ch.id)) return ctx.error(`Aucune réaction automatique dans ${ch}.`);
          ctx.kami.settings.patch(ctx.guild.id, "autoreact", { items: items.filter((i) => i.channelId !== ch.id) });
          return ctx.success(`Réactions automatiques retirées de ${ch}.`);
        },
      },
      {
        name: "list",
        description: "Liste les réactions automatiques",
        async run(ctx) {
          const items = ctx.kami.settings.section(ctx.guild.id, "autoreact").items;
          return ctx.cards({
            icon: "sparkles",
            eyebrow: "Communauté",
            title: "Réactions automatiques",
            body: [items.map((i) => `<#${i.channelId}> → ${i.emojis.join(" ")}`).join("\n") || `${icon("info")} Aucune. \`${ctx.prefix}autoreact add #salon 👍 👎\``],
          });
        },
      },
    ],
  };
}

const stickyTimers = new Map<string, NodeJS.Timeout>();

async function repostSticky(kami: Kami, guild: Guild, channelId: string): Promise<void> {
  const item = kami.settings.section(guild.id, "sticky").items.find((i) => i.channelId === channelId);
  const channel = sendableChannel(guild, channelId);
  if (!item || !channel) return;
  const state = kami.db.select().from(stickyState).where(eq(stickyState.channelId, channelId)).get();
  if (state?.lastMessageId) await channel.messages.delete(state.lastMessageId).catch(() => {});
  const view = card({ accent: "community", body: [item.content, `-# ${icon("flag")} Message épinglé · ${kami.settings.section(guild.id, "general").footer}`] });
  const msg = await channel.send(v2Message([view])).catch(() => null);
  kami.db
    .insert(stickyState)
    .values({ channelId, lastMessageId: msg?.id ?? null })
    .onConflictDoUpdate({ target: stickyState.channelId, set: { lastMessageId: msg?.id ?? null } })
    .run();
}

export function onStickyMessage(kami: Kami, message: Message<true>): void {
  if (message.author.bot) return;
  if (!kami.settings.section(message.guildId, "sticky").items.some((i) => i.channelId === message.channelId)) return;
  const existing = stickyTimers.get(message.channelId);
  if (existing) clearTimeout(existing);
  stickyTimers.set(
    message.channelId,
    setTimeout(() => {
      stickyTimers.delete(message.channelId);
      void repostSticky(kami, message.guild, message.channelId).catch((err) => kami.log.warn({ err }, "Sticky impossible"));
    }, 3000),
  );
}

export function stickyCommand(): Command {
  return {
    name: "sticky",
    description: "Message qui reste toujours en bas d'un salon",
    category: "communaute",
    level: PermLevel.Owner,
    slash: { group: "community" },
    defaultSubcommand: "list",
    subcommands: [
      {
        name: "set",
        description: "Définit le message épinglé en bas d'un salon",
        options: [
          { name: "salon", description: "Salon", type: "channel", required: true, channelTypes: [ChannelType.GuildText, ChannelType.GuildAnnouncement] },
          { name: "texte", description: "Contenu", type: "string", required: true, rest: true },
        ],
        async run(ctx) {
          const ch = ctx.channelArg("salon")!;
          if (!sendableChannel(ctx.guild, ch.id)) return ctx.error(`Je ne peux pas écrire dans ${ch}.`);
          const items = ctx.kami.settings.section(ctx.guild.id, "sticky").items.filter((i) => i.channelId !== ch.id);
          ctx.kami.settings.patch(ctx.guild.id, "sticky", { items: [...items, { channelId: ch.id, content: ctx.string("texte")!.slice(0, 2000) }] });
          await repostSticky(ctx.kami, ctx.guild, ch.id);
          return ctx.success(`Message épinglé en bas de ${ch}.`, true);
        },
      },
      {
        name: "remove",
        description: "Retire le message épinglé d'un salon",
        options: [{ name: "salon", description: "Salon", type: "channel", required: true }],
        async run(ctx) {
          const ch = ctx.channelArg("salon")!;
          const items = ctx.kami.settings.section(ctx.guild.id, "sticky").items;
          if (!items.some((i) => i.channelId === ch.id)) return ctx.error(`Aucun message épinglé dans ${ch}.`);
          ctx.kami.settings.patch(ctx.guild.id, "sticky", { items: items.filter((i) => i.channelId !== ch.id) });
          const state = ctx.kami.db.select().from(stickyState).where(eq(stickyState.channelId, ch.id)).get();
          if (state?.lastMessageId && ch.isTextBased()) await ch.messages.delete(state.lastMessageId).catch(() => {});
          ctx.kami.db.delete(stickyState).where(eq(stickyState.channelId, ch.id)).run();
          return ctx.success(`Message épinglé retiré de ${ch}.`);
        },
      },
      {
        name: "list",
        description: "Liste les messages épinglés en bas",
        async run(ctx) {
          const items = ctx.kami.settings.section(ctx.guild.id, "sticky").items;
          return ctx.cards({
            icon: "flag",
            eyebrow: "Communauté",
            title: "Messages épinglés en bas",
            body: [
              items.map((i) => `<#${i.channelId}>\n-# ${i.content.replace(/\n/g, " ").slice(0, 120)}${i.content.length > 120 ? "…" : ""}`).join("\n") ||
                `${icon("info")} Aucun. \`${ctx.prefix}sticky set #salon <texte>\``,
            ],
          });
        },
      },
    ],
  };
}
