import { PermLevel } from "@kami/core";
import { COUNTER_TYPES } from "@kami/core/settings";
import { ChannelType, type Guild, OverwriteType, PermissionFlagsBits } from "discord.js";
import type { Kami } from "../../framework/kami";
import type { Command } from "../../framework/types";
import { icon } from "../../ui/icons";
import { renderCounter } from "./logic";

type CounterType = (typeof COUNTER_TYPES)[number];

const TYPE_LABELS: Record<CounterType, string> = {
  members: "Membres",
  humans: "Humains",
  bots: "Bots",
  online: "En ligne",
  voice: "En vocal",
  boosts: "Boosts",
  role: "Membres d'un rôle",
  channels: "Salons",
  roles: "Rôles",
};

const renames = new Map<string, number[]>();

function canRename(channelId: string): boolean {
  const recent = (renames.get(channelId) ?? []).filter((t) => Date.now() - t < 600_000);
  renames.set(channelId, recent);
  return recent.length < 2;
}

export function counterValue(guild: Guild, type: CounterType, roleId: string | null): number {
  switch (type) {
    case "members":
      return guild.memberCount;
    case "humans":
      return guild.members.cache.filter((m) => !m.user.bot).size;
    case "bots":
      return guild.members.cache.filter((m) => m.user.bot).size;
    case "online":
      return guild.presences.cache.filter((p) => p.status !== "offline" && !p.user?.bot).size;
    case "voice":
      return guild.voiceStates.cache.filter((v) => !!v.channelId && !v.member?.user.bot).size;
    case "boosts":
      return guild.premiumSubscriptionCount ?? 0;
    case "role":
      return roleId ? (guild.roles.cache.get(roleId)?.members.size ?? 0) : 0;
    case "channels":
      return guild.channels.cache.filter((c) => !c.isThread() && c.type !== ChannelType.GuildCategory).size;
    case "roles":
      return guild.roles.cache.size - 1;
  }
}

export async function refreshCounters(kami: Kami, guild: Guild): Promise<number> {
  const items = kami.settings.section(guild.id, "counters").items;
  let updated = 0;
  for (const item of items) {
    const channel = guild.channels.cache.get(item.channelId);
    if (!channel || channel.isThread() || !("setName" in channel)) continue;
    if (!channel.manageable) continue;
    const name = renderCounter(item.template, counterValue(guild, item.type, item.roleId));
    if (channel.name === name || !canRename(channel.id)) continue;
    renames.get(channel.id)!.push(Date.now());
    await channel.setName(name, "Compteur Fucord").then(() => updated++).catch((err) => kami.log.warn({ err, channelId: channel.id }, "Renommage du compteur impossible"));
  }
  return updated;
}

export async function refreshAllCounters(kami: Kami): Promise<void> {
  for (const guild of kami.client.guilds.cache.values()) {
    if (kami.settings.section(guild.id, "counters").items.length) await refreshCounters(kami, guild);
  }
}

const TYPE_CHOICES = COUNTER_TYPES.map((t) => ({ name: `${t} (${TYPE_LABELS[t]})`, value: t }));

export function counterCommand(): Command {
  return {
    name: "counter",
    aliases: ["counters", "compteur"],
    description: "Salons compteurs (membres, bots, vocal, boosts…) mis à jour automatiquement",
    category: "communaute",
    level: PermLevel.Owner,
    slash: { group: "community" },
    defaultSubcommand: "list",
    subcommands: [
      {
        name: "add",
        description: "Transforme un salon existant en compteur",
        options: [
          { name: "salon", description: "Salon", type: "channel", required: true },
          { name: "type", description: "Statistique", type: "string", required: true, choices: TYPE_CHOICES },
          { name: "role", description: "Rôle (pour le type role)", type: "role" },
          { name: "modele", description: "Modèle, ex : 👥 Membres : {count}", type: "string", rest: true },
        ],
        async run(ctx) {
          const ch = ctx.channelArg("salon")!;
          const type = ctx.string("type") as CounterType;
          const role = ctx.role("role");
          if (type === "role" && !role) return ctx.error("Précise le rôle à compter.");
          const items = ctx.kami.settings.section(ctx.guild.id, "counters").items.filter((i) => i.channelId !== ch.id);
          const template = ctx.string("modele") ?? `${TYPE_LABELS[type]} : {count}`;
          ctx.kami.settings.patch(ctx.guild.id, "counters", { items: [...items, { channelId: ch.id, type, template, roleId: role?.id ?? null }] });
          await refreshCounters(ctx.kami, ctx.guild);
          return ctx.success(`${ch} est maintenant un compteur **${TYPE_LABELS[type]}**.`);
        },
      },
      {
        name: "create",
        description: "Crée un salon vocal verrouillé servant de compteur",
        options: [
          { name: "type", description: "Statistique", type: "string", required: true, choices: TYPE_CHOICES },
          { name: "role", description: "Rôle (pour le type role)", type: "role" },
          { name: "modele", description: "Modèle, ex : 👥 Membres : {count}", type: "string", rest: true },
        ],
        async run(ctx) {
          if (!ctx.guild.members.me?.permissions.has(PermissionFlagsBits.ManageChannels)) return ctx.error("Il me faut la permission **Gérer les salons**.");
          const type = ctx.string("type") as CounterType;
          const role = ctx.role("role");
          if (type === "role" && !role) return ctx.error("Précise le rôle à compter.");
          const template = ctx.string("modele") ?? `${TYPE_LABELS[type]} : {count}`;
          const channel = await ctx.guild.channels.create({
            name: renderCounter(template, counterValue(ctx.guild, type, role?.id ?? null)),
            type: ChannelType.GuildVoice,
            position: 0,
            permissionOverwrites: [
              { id: ctx.guild.roles.everyone.id, deny: [PermissionFlagsBits.Connect], type: OverwriteType.Role },
              { id: ctx.guild.members.me.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.ManageChannels], type: OverwriteType.Member },
            ],
            reason: "Compteur Fucord",
          });
          const items = ctx.kami.settings.section(ctx.guild.id, "counters").items;
          ctx.kami.settings.patch(ctx.guild.id, "counters", { items: [...items, { channelId: channel.id, type, template, roleId: role?.id ?? null }] });
          return ctx.success(`Compteur créé : ${channel}.`);
        },
      },
      {
        name: "remove",
        description: "Retire un compteur (le salon est conservé)",
        options: [{ name: "salon", description: "Salon", type: "channel", required: true }],
        async run(ctx) {
          const ch = ctx.channelArg("salon")!;
          const items = ctx.kami.settings.section(ctx.guild.id, "counters").items;
          if (!items.some((i) => i.channelId === ch.id)) return ctx.error(`${ch} n'est pas un compteur.`);
          ctx.kami.settings.patch(ctx.guild.id, "counters", { items: items.filter((i) => i.channelId !== ch.id) });
          return ctx.success(`${ch} n'est plus un compteur.`);
        },
      },
      {
        name: "list",
        description: "Liste les compteurs",
        async run(ctx) {
          const items = ctx.kami.settings.section(ctx.guild.id, "counters").items;
          const lines = items.map(
            (i) =>
              `<#${i.channelId}> · **${counterValue(ctx.guild, i.type, i.roleId).toLocaleString("fr-FR")}**\n-# ${TYPE_LABELS[i.type]}${i.roleId ? ` (<@&${i.roleId}>)` : ""} · modèle \`${i.template}\``,
          );
          return ctx.cards({
            icon: "chart",
            eyebrow: "Communauté",
            title: "Compteurs",
            body: [lines.join("\n") || `${icon("info")} Aucun compteur. \`${ctx.prefix}counter create <type>\``, "-# Mis à jour toutes les 10 minutes (limite de Discord sur les renommages)."],
          });
        },
      },
      {
        name: "refresh",
        description: "Met à jour les compteurs maintenant",
        async run(ctx) {
          const n = await refreshCounters(ctx.kami, ctx.guild);
          return ctx.success(`${n} compteur(s) mis à jour (les autres sont déjà à jour ou limités par Discord).`);
        },
      },
    ],
  };
}
