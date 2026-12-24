import { PermLevel } from "@kami/core";
import type { RolePerm } from "@kami/core/db";
import { ChannelType, type Client, type Guild } from "discord.js";
import type { Kami } from "../../framework/kami";
import type { Command } from "../../framework/types";
import { chunkText, derank } from "../../framework/util";

const listText = (ids: string[], extra?: (id: string) => string) =>
  ids.length ? chunkText(ids.map((id, i) => `\`${i + 1}.\` <@${id}> (\`${id}\`)${extra ? ` ${extra(id)}` : ""}`), 3900)[0]! : "*Vide*";

export async function blacklistBanEverywhere(kami: Kami, userId: string, reason: string): Promise<number> {
  let banned = 0;
  for (const guild of kami.client.guilds.cache.values()) {
    if (!guild.members.me?.permissions.has("BanMembers")) continue;
    if (guild.ownerId === userId) continue;
    try {
      await guild.bans.create(userId, { reason: `Blacklist Fucord : ${reason}`.slice(0, 512) });
      banned++;
      await kami.logger.log({ guildId: guild.id, category: "moderation", event: "blacklist_ban", summary: `<@${userId}> banni (blacklist) : ${reason}`, targetId: userId });
    } catch {}
  }
  return banned;
}

export async function blacklistUnbanEverywhere(client: Client, userId: string): Promise<number> {
  let n = 0;
  for (const guild of client.guilds.cache.values()) {
    const ok = await guild.bans.remove(userId, "Retrait de la blacklist Fucord").then(() => true).catch(() => false);
    if (ok) n++;
  }
  return n;
}

async function derankEverywhere(client: Client, userId: string): Promise<number> {
  let n = 0;
  for (const guild of client.guilds.cache.values()) {
    const member = await guild.members.fetch(userId).catch(() => null);
    if (member) n += await derank(member, "Blacklist rank Fucord").catch(() => 0);
  }
  return n;
}

export function ownerCommand(): Command {
  return {
    name: "owner",
    description: "Gère les owners du bot (accès total et accès au dashboard)",
    category: "bot",
    level: PermLevel.Creator,
    defaultSubcommand: "list",
    subcommands: [
      {
        name: "add",
        description: "Ajoute un owner",
        options: [{ name: "utilisateur", description: "Utilisateur", type: "user", required: true }],
        async run(ctx) {
          const user = ctx.userArg("utilisateur")!;
          if (user.bot) return ctx.error("Un bot ne peut pas être owner.");
          if (!ctx.kami.perms.addOwner(user.id, ctx.user.id)) return ctx.error(`${user} est déjà owner.`);
          return ctx.success(`${user} est désormais **owner** du bot.`);
        },
      },
      {
        name: "remove",
        aliases: ["del"],
        description: "Retire un owner",
        options: [{ name: "utilisateur", description: "Utilisateur", type: "user", required: true }],
        async run(ctx) {
          const user = ctx.userArg("utilisateur")!;
          if (!ctx.kami.perms.removeOwner(user.id)) return ctx.error(`${user} n'est pas owner.`);
          return ctx.success(`${user} n'est plus owner.`);
        },
      },
      {
        name: "list",
        description: "Liste les owners",
        level: PermLevel.BotOwner,
        async run(ctx) {
          return ctx.reply({ embeds: [ctx.embed().setTitle("👑 Owners du bot").setDescription(listText(ctx.kami.perms.ownerIds()))] });
        },
      },
      {
        name: "clear",
        description: "Retire tous les owners",
        async run(ctx) {
          return ctx.success(`${ctx.kami.perms.clearOwners()} owner(s) retiré(s).`);
        },
      },
    ],
  };
}

export function whitelistCommand(): Command {
  return {
    name: "wl",
    aliases: ["whitelist"],
    description: "Gère la whitelist (exemptée de l'anti-raid, ne donne aucune permission sur le bot)",
    category: "antiraid",
    level: PermLevel.BotOwner,
    defaultSubcommand: "list",
    subcommands: [
      {
        name: "add",
        description: "Ajoute un membre à la whitelist",
        options: [{ name: "utilisateur", description: "Utilisateur", type: "user", required: true }],
        async run(ctx) {
          const user = ctx.userArg("utilisateur")!;
          if (!ctx.kami.perms.addWhitelist(ctx.guild.id, user.id, ctx.user.id)) return ctx.error(`${user} est déjà whitelist.`);
          await ctx.kami.logger.log({ guildId: ctx.guild.id, category: "raid", event: "wl_add", summary: `${user} ajouté à la whitelist par ${ctx.user}`, actorId: ctx.user.id, targetId: user.id });
          return ctx.success(`${user} est désormais **whitelist**.`);
        },
      },
      {
        name: "remove",
        aliases: ["del"],
        description: "Retire un membre de la whitelist",
        options: [{ name: "utilisateur", description: "Utilisateur", type: "user", required: true }],
        async run(ctx) {
          const user = ctx.userArg("utilisateur")!;
          if (!ctx.kami.perms.removeWhitelist(ctx.guild.id, user.id)) return ctx.error(`${user} n'est pas whitelist.`);
          await ctx.kami.logger.log({ guildId: ctx.guild.id, category: "raid", event: "wl_remove", summary: `${user} retiré de la whitelist par ${ctx.user}`, actorId: ctx.user.id, targetId: user.id });
          return ctx.success(`${user} n'est plus whitelist.`);
        },
      },
      {
        name: "list",
        description: "Liste la whitelist",
        async run(ctx) {
          return ctx.reply({ embeds: [ctx.embed().setTitle("🛡️ Whitelist").setDescription(listText(ctx.kami.perms.whitelistOf(ctx.guild.id)))] });
        },
      },
      {
        name: "clear",
        description: "Vide la whitelist",
        async run(ctx) {
          return ctx.success(`${ctx.kami.perms.clearWhitelist(ctx.guild.id)} membre(s) retiré(s) de la whitelist.`);
        },
      },
    ],
  };
}

export function blacklistCommand(): Command {
  return {
    name: "bl",
    aliases: ["blacklist"],
    description: "Blacklist globale : bannit l'utilisateur de tous les serveurs du bot et le re-bannit s'il est débanni",
    category: "antiraid",
    level: PermLevel.BotOwner,
    defaultSubcommand: "list",
    subcommands: [
      {
        name: "add",
        description: "Blacklist un utilisateur",
        options: [
          { name: "utilisateur", description: "Utilisateur", type: "user", required: true },
          { name: "raison", description: "Raison", type: "string", rest: true },
        ],
        async run(ctx) {
          const user = ctx.userArg("utilisateur")!;
          if (ctx.kami.perms.isBotOwner(user.id) || user.id === ctx.kami.client.user?.id) return ctx.error("Impossible de blacklist un owner ou le bot.");
          const reason = ctx.string("raison") ?? "Aucune raison";
          ctx.kami.perms.addBlacklist(user.id, reason, ctx.user.id);
          await ctx.defer();
          const n = await blacklistBanEverywhere(ctx.kami, user.id, reason);
          return ctx.success(`**${user.tag}** (\`${user.id}\`) a été blacklist et banni de ${n} serveur(s).\nRaison : ${reason}`);
        },
      },
      {
        name: "remove",
        aliases: ["del"],
        description: "Retire un utilisateur de la blacklist et le débannit",
        options: [{ name: "utilisateur", description: "Utilisateur", type: "user", required: true }],
        async run(ctx) {
          const user = ctx.userArg("utilisateur")!;
          if (!ctx.kami.perms.removeBlacklist(user.id)) return ctx.error(`${user.tag} n'est pas blacklist.`);
          const n = await blacklistUnbanEverywhere(ctx.kami.client, user.id);
          return ctx.success(`**${user.tag}** retiré de la blacklist (débanni de ${n} serveur(s)).`);
        },
      },
      {
        name: "list",
        description: "Liste la blacklist",
        async run(ctx) {
          const entries = ctx.kami.perms.blacklistEntries();
          const reasons = new Map(entries.map((e) => [e.userId, e.reason]));
          return ctx.reply({
            embeds: [ctx.embed().setTitle("⛔ Blacklist").setDescription(listText(entries.map((e) => e.userId), (id) => (reasons.get(id) ? `— ${reasons.get(id)}` : "")))],
          });
        },
      },
      {
        name: "clear",
        description: "Vide la blacklist et débannit tout le monde",
        level: PermLevel.Creator,
        async run(ctx) {
          await ctx.defer();
          const ids = ctx.kami.perms.clearBlacklist();
          for (const id of ids) await blacklistUnbanEverywhere(ctx.kami.client, id);
          return ctx.success(`${ids.length} utilisateur(s) retiré(s) de la blacklist.`);
        },
      },
    ],
  };
}

export function blacklistRankCommand(): Command {
  return {
    name: "blrank",
    aliases: ["blacklistrank"],
    description: "Empêche un utilisateur d'obtenir des rôles (tout rôle ajouté est retiré)",
    category: "antiraid",
    level: PermLevel.BotOwner,
    defaultSubcommand: "list",
    subcommands: [
      {
        name: "add",
        description: "Ajoute un utilisateur à la blacklist rank",
        options: [{ name: "utilisateur", description: "Utilisateur", type: "user", required: true }],
        async run(ctx) {
          const user = ctx.userArg("utilisateur")!;
          if (ctx.kami.perms.isBotOwner(user.id)) return ctx.error("Impossible sur un owner.");
          if (!ctx.kami.perms.addBlacklistRank(user.id, ctx.user.id)) return ctx.error(`${user} est déjà blacklist rank.`);
          const n = await derankEverywhere(ctx.kami.client, user.id);
          return ctx.success(`${user} est blacklist rank (${n} rôle(s) retiré(s)).`);
        },
      },
      {
        name: "remove",
        aliases: ["del"],
        description: "Retire un utilisateur de la blacklist rank",
        options: [{ name: "utilisateur", description: "Utilisateur", type: "user", required: true }],
        async run(ctx) {
          const user = ctx.userArg("utilisateur")!;
          if (!ctx.kami.perms.removeBlacklistRank(user.id)) return ctx.error(`${user} n'est pas blacklist rank.`);
          return ctx.success(`${user} n'est plus blacklist rank.`);
        },
      },
      {
        name: "list",
        description: "Liste la blacklist rank",
        async run(ctx) {
          return ctx.reply({ embeds: [ctx.embed().setTitle("🚫 Blacklist rank").setDescription(listText(ctx.kami.perms.blacklistRankIds()))] });
        },
      },
      {
        name: "clear",
        description: "Vide la blacklist rank",
        async run(ctx) {
          return ctx.success(`${ctx.kami.perms.clearBlacklistRank()} utilisateur(s) retiré(s).`);
        },
      },
    ],
  };
}

const PERM_CHOICES = [
  { name: "mods", value: "mods" },
  { name: "admin", value: "admin" },
  { name: "owner", value: "owner" },
  { name: "giveaway", value: "giveaway" },
];

export function permCommand(): Command {
  return {
    name: "perm",
    description: "Donne des permissions sur le bot à des rôles (mods < admin < owner, + giveaway)",
    category: "gestion",
    level: PermLevel.BotOwner,
    defaultSubcommand: "list",
    subcommands: [
      {
        name: "set",
        aliases: ["add"],
        description: "Donne une permission à un rôle",
        options: [
          { name: "permission", description: "Permission", type: "string", required: true, choices: PERM_CHOICES },
          { name: "role", description: "Rôle", type: "role", required: true },
        ],
        async run(ctx) {
          const perm = ctx.string("permission") as RolePerm;
          const role = ctx.role("role")!;
          if (!ctx.kami.perms.setRolePerm(ctx.guild.id, role.id, perm)) return ctx.error(`${role} a déjà la permission **${perm}**.`);
          return ctx.success(`${role} a désormais la permission **${perm}**.`);
        },
      },
      {
        name: "del",
        aliases: ["remove"],
        description: "Retire une permission d'un rôle",
        options: [
          { name: "permission", description: "Permission", type: "string", required: true, choices: PERM_CHOICES },
          { name: "role", description: "Rôle", type: "role", required: true },
        ],
        async run(ctx) {
          const perm = ctx.string("permission") as RolePerm;
          const role = ctx.role("role")!;
          if (!ctx.kami.perms.delRolePerm(ctx.guild.id, role.id, perm)) return ctx.error(`${role} n'a pas la permission **${perm}**.`);
          return ctx.success(`${role} n'a plus la permission **${perm}**.`);
        },
      },
      {
        name: "list",
        description: "Liste les rôles ayant des permissions sur le bot",
        level: PermLevel.Admin,
        async run(ctx) {
          const entries = ctx.kami.perms.permRolesOf(ctx.guild.id);
          const embed = ctx.embed().setTitle("🔐 Permissions du bot");
          for (const perm of ["giveaway", "mods", "admin", "owner"] as RolePerm[]) {
            const roles = entries.filter((e) => e.perm === perm).map((e) => `<@&${e.roleId}>`);
            embed.addFields({ name: `Permission ${perm}`, value: roles.join("\n") || "❌", inline: true });
          }
          return ctx.reply({ embeds: [embed] });
        },
      },
      {
        name: "clear",
        description: "Retire toutes les permissions de rôles",
        async run(ctx) {
          return ctx.success(`${ctx.kami.perms.clearRolePerms(ctx.guild.id)} permission(s) retirée(s).`);
        },
      },
    ],
  };
}

export function publicCommand(): Command {
  return {
    name: "public",
    description: "Salons où les commandes publiques sont autorisées (aucun = partout)",
    category: "gestion",
    level: PermLevel.BotOwner,
    defaultSubcommand: "list",
    subcommands: [
      {
        name: "add",
        description: "Autorise les commandes publiques dans un salon",
        options: [{ name: "salon", description: "Salon", type: "channel", required: true, channelTypes: [ChannelType.GuildText, ChannelType.GuildAnnouncement] }],
        async run(ctx) {
          const ch = ctx.channelArg("salon")!;
          if (!ctx.kami.perms.addPublicChannel(ctx.guild.id, ch.id)) return ctx.error(`${ch} est déjà public.`);
          return ctx.success(`Commandes publiques autorisées dans ${ch}.`);
        },
      },
      {
        name: "remove",
        aliases: ["del"],
        description: "Retire un salon public",
        options: [{ name: "salon", description: "Salon", type: "channel", required: true }],
        async run(ctx) {
          const ch = ctx.channelArg("salon")!;
          if (!ctx.kami.perms.removePublicChannel(ctx.guild.id, ch.id)) return ctx.error(`${ch} n'est pas public.`);
          return ctx.success(`${ch} n'est plus public.`);
        },
      },
      {
        name: "list",
        description: "Liste les salons publics",
        async run(ctx) {
          const ids = ctx.kami.perms.publicChannelsOf(ctx.guild.id);
          return ctx.info(ids.length ? ids.map((id) => `<#${id}>`).join("\n") : "Aucun salon public défini : les commandes publiques fonctionnent partout.");
        },
      },
      {
        name: "clear",
        description: "Retire tous les salons publics",
        async run(ctx) {
          return ctx.success(`${ctx.kami.perms.clearPublicChannels(ctx.guild.id)} salon(s) retiré(s).`);
        },
      },
    ],
  };
}

export function enforceBlacklistOnJoin(kami: Kami, guild: Guild, userId: string): Promise<unknown> | void {
  if (!kami.perms.isBlacklisted(userId)) return;
  const reason = kami.perms.blacklistReason(userId) ?? "Blacklist";
  return guild.bans.create(userId, { reason: `Blacklist Fucord : ${reason}`.slice(0, 512) }).catch(() => {});
}
