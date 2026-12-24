import { PERM_LABELS, PermLevel } from "@kami/core";
import {
  ChannelType,
  GuildDefaultMessageNotifications,
  GuildExplicitContentFilter,
  type GuildMember,
  GuildPremiumTier,
  GuildVerificationLevel,
  PermissionFlagsBits,
  type PermissionsBitField,
  type User,
} from "discord.js";
import type { CommandContext } from "../../framework/context";
import type { Command } from "../../framework/types";
import { chunkText, DANGEROUS_PERMISSIONS, ts } from "../../framework/util";
import { icon } from "../../ui/icons";
import { CalcError, evaluate, formatResult } from "./calc";

const util = { group: "util" } as const;

const VERIFICATION: Record<GuildVerificationLevel, string> = {
  [GuildVerificationLevel.None]: "Aucune",
  [GuildVerificationLevel.Low]: "Faible",
  [GuildVerificationLevel.Medium]: "Moyenne",
  [GuildVerificationLevel.High]: "Élevée",
  [GuildVerificationLevel.VeryHigh]: "Très élevée",
};

const FILTER: Record<GuildExplicitContentFilter, string> = {
  [GuildExplicitContentFilter.Disabled]: "Désactivé",
  [GuildExplicitContentFilter.MembersWithoutRoles]: "Membres sans rôle",
  [GuildExplicitContentFilter.AllMembers]: "Tous les membres",
};

const CHANNEL_TYPE: Partial<Record<ChannelType, string>> = {
  [ChannelType.GuildText]: "Textuel",
  [ChannelType.GuildVoice]: "Vocal",
  [ChannelType.GuildCategory]: "Catégorie",
  [ChannelType.GuildAnnouncement]: "Annonces",
  [ChannelType.GuildStageVoice]: "Conférence",
  [ChannelType.GuildForum]: "Forum",
  [ChannelType.GuildMedia]: "Médias",
  [ChannelType.PublicThread]: "Fil public",
  [ChannelType.PrivateThread]: "Fil privé",
  [ChannelType.AnnouncementThread]: "Fil d'annonce",
};

const PERM_FR: Partial<Record<keyof typeof PermissionFlagsBits, string>> = {
  Administrator: "Administrateur",
  BanMembers: "Bannir",
  KickMembers: "Expulser",
  ManageGuild: "Gérer le serveur",
  ManageRoles: "Gérer les rôles",
  ManageChannels: "Gérer les salons",
  ManageWebhooks: "Gérer les webhooks",
  ModerateMembers: "Exclure temporairement",
  MentionEveryone: "Mentionner @everyone",
  ManageGuildExpressions: "Gérer les expressions",
  ManageMessages: "Gérer les messages",
  ManageNicknames: "Gérer les pseudos",
  ViewAuditLog: "Voir les logs",
};

function keyPermissions(perms: Readonly<PermissionsBitField>): string {
  if (perms.has(PermissionFlagsBits.Administrator)) return `${icon("crown")} Administrateur (toutes les permissions)`;
  const names = perms
    .toArray()
    .filter((p) => (PermissionFlagsBits[p] & DANGEROUS_PERMISSIONS) !== 0n || p === "ViewAuditLog")
    .map((p) => `\`${PERM_FR[p] ?? p}\``);
  return names.length ? names.join(" ") : "Aucune permission sensible";
}

function dated(ms: number | null | undefined): string {
  return ms ? `${ts(ms, "D")} · ${ts(ms, "R")}` : "Inconnu";
}

async function targetUser(ctx: CommandContext): Promise<{ user: User; member: GuildMember | null }> {
  const user = ctx.userArg("membre") ?? ctx.user;
  const member = ctx.memberArg("membre") ?? (await ctx.guild.members.fetch(user.id).catch(() => null));
  return { user, member: member && "user" in member ? member : null };
}

function listMembers(ctx: CommandContext, iconName: "crown" | "server" | "shieldAlert", title: string, members: GuildMember[]) {
  const lines = members.map((m, i) => `\`${String(i + 1).padStart(2, "0")}\` ${m} · \`${m.user.tag}\``);
  return ctx.cards({
    accent: "info",
    icon: iconName,
    eyebrow: `${members.length} membre${members.length > 1 ? "s" : ""}`,
    title,
    body: [chunkText(lines, 3500)[0] ?? "*Aucun.*"],
  });
}

export function infoCommands(): Command[] {
  return [
    {
      name: "pic",
      aliases: ["pp", "avatar", "pfp"],
      description: "Affiche la photo de profil d'un utilisateur",
      category: "utilitaire",
      level: PermLevel.Public,
      slash: util,
      options: [{ name: "membre", description: "Utilisateur", type: "user" }],
      async run(ctx) {
        const { user, member } = await targetUser(ctx);
        const global = user.displayAvatarURL({ size: 4096 });
        const serverAvatar = member?.avatar ? member.displayAvatarURL({ size: 4096 }) : null;
        return ctx.cards({
          icon: "image",
          eyebrow: "Photo de profil",
          title: member?.displayName ?? user.username,
          description: [`[Avatar global](${global})`, serverAvatar ? `[Avatar du serveur](${serverAvatar})` : null].filter(Boolean).join("  ·  "),
          images: serverAvatar ? [serverAvatar, global] : [global],
        });
      },
    },
    {
      name: "banner",
      aliases: ["banniere"],
      description: "Affiche la bannière d'un utilisateur",
      category: "utilitaire",
      level: PermLevel.Public,
      slash: util,
      options: [{ name: "membre", description: "Utilisateur", type: "user" }],
      async run(ctx) {
        const base = ctx.userArg("membre") ?? ctx.user;
        const user = await base.fetch(true);
        const url = user.bannerURL({ size: 4096 });
        if (!url) return ctx.info(`**${user.username}** n'a pas de bannière${user.hexAccentColor ? ` · couleur d'accent \`${user.hexAccentColor}\`` : ""}.`);
        return ctx.cards({ icon: "image", eyebrow: "Bannière", title: user.username, description: `[Lien direct](${url})`, images: [url] });
      },
    },
    {
      name: "calc",
      aliases: ["calcul", "math"],
      description: "Calcule une expression mathématique (+ − × ÷ ^ %, sqrt, sin, log, ln, pi…)",
      category: "utilitaire",
      level: PermLevel.Public,
      slash: util,
      options: [{ name: "expression", description: "Expression à calculer", type: "string", required: true, rest: true }],
      async run(ctx) {
        const expr = ctx.string("expression")!;
        try {
          const result = formatResult(evaluate(expr));
          return ctx.cards({
            accent: "info",
            icon: "chart",
            eyebrow: "Calcul",
            title: `= ${result}`,
            body: [`-# EXPRESSION\n\`\`\`${expr.slice(0, 1000)}\`\`\``],
          });
        } catch (err) {
          if (err instanceof CalcError) return ctx.error(err.message);
          throw err;
        }
      },
    },
    {
      name: "userinfo",
      aliases: ["ui", "whois"],
      description: "Informations détaillées sur un utilisateur",
      category: "utilitaire",
      level: PermLevel.Admin,
      slash: util,
      options: [{ name: "membre", description: "Utilisateur", type: "user" }],
      async run(ctx) {
        const { user, member } = await targetUser(ctx);
        const full = await user.fetch(true).catch(() => user);
        const level = ctx.kami.perms.levelOfUser(ctx.guild, user.id);
        const flags = [
          ctx.kami.perms.isBotOwner(user.id) ? `${icon("crown")} Owner du bot` : null,
          ctx.kami.perms.isWhitelisted(ctx.guild.id, user.id) ? `${icon("shieldCheck")} Whitelist` : null,
          ctx.kami.perms.isBlacklisted(user.id) ? `${icon("ban")} Blacklist` : null,
          ctx.kami.perms.isBlacklistRank(user.id) ? `${icon("lock")} Blacklist rank` : null,
        ].filter(Boolean);
        const fields = [
          { name: "Identifiant", value: `\`${user.id}\``, inline: true },
          { name: "Type", value: user.bot ? `${icon("server")} Bot` : `${icon("user")} Utilisateur`, inline: true },
          { name: "Rang Fucord", value: PERM_LABELS[level], inline: true },
          { name: "Compte créé", value: dated(user.createdTimestamp) },
        ];
        if (member) {
          const roles = member.roles.cache.filter((r) => r.id !== ctx.guild.id).sort((a, b) => b.position - a.position);
          fields.push(
            { name: "Arrivée sur le serveur", value: dated(member.joinedTimestamp) },
            { name: "Pseudo", value: member.nickname ?? "—", inline: true },
            { name: "Rôle le plus haut", value: member.roles.highest.id === ctx.guild.id ? "—" : `${member.roles.highest}`, inline: true },
            { name: "Booste depuis", value: member.premiumSinceTimestamp ? ts(member.premiumSinceTimestamp, "R") : "—", inline: true },
            { name: `Rôles · ${roles.size}`, value: roles.size ? roles.first(30).join(" ").slice(0, 1500) : "*Aucun*" },
            { name: "Permissions clés", value: keyPermissions(member.permissions).slice(0, 1500) },
          );
          if (member.communicationDisabledUntilTimestamp && member.communicationDisabledUntilTimestamp > Date.now()) {
            fields.push({ name: "Exclu jusqu'à", value: dated(member.communicationDisabledUntilTimestamp) });
          }
        } else fields.push({ name: "Serveur", value: "*N'est pas membre de ce serveur.*" });
        if (flags.length) fields.push({ name: "Statut Fucord", value: flags.join("  ·  ") });
        const banner = full.bannerURL({ size: 1024 });
        return ctx.cards({
          accent: user.bot ? "info" : "kami",
          eyebrow: user.bot ? "Fiche bot" : "Fiche membre",
          title: member?.displayName ?? user.username,
          description: `${user} · \`@${user.username}\``,
          thumbnail: member?.displayAvatarURL({ size: 512 }) ?? user.displayAvatarURL({ size: 512 }),
          fields,
          images: banner ? [banner] : undefined,
        });
      },
    },
    {
      name: "serverinfo",
      aliases: ["si", "guildinfo"],
      description: "Informations sur le serveur",
      category: "utilitaire",
      level: PermLevel.Admin,
      slash: util,
      async run(ctx) {
        const g = ctx.guild;
        await g.fetch().catch(() => null);
        const members = g.members.cache;
        const bots = members.filter((m) => m.user.bot).size;
        const online = members.filter((m) => !!m.presence && m.presence.status !== "offline").size;
        const count = (types: ChannelType[]) => g.channels.cache.filter((c) => types.includes(c.type)).size;
        const owner = await g.fetchOwner().catch(() => null);
        const fields = [
          { name: "Propriétaire", value: owner ? `${owner} · \`${owner.user.tag}\`` : `<@${g.ownerId}>`, inline: true },
          { name: "Identifiant", value: `\`${g.id}\``, inline: true },
          { name: "Créé", value: dated(g.createdTimestamp) },
          {
            name: "Population",
            value: `${icon("users")} **${g.memberCount}** membres  ·  ${icon("activity")} **${online}** en ligne  ·  ${icon("user")} ${g.memberCount - bots} humains  ·  ${icon("server")} ${bots} bots`,
          },
          {
            name: "Salons",
            value: `${icon("hash")} ${count([ChannelType.GuildText, ChannelType.GuildAnnouncement])} textuels  ·  ${icon("voice")} ${count([ChannelType.GuildVoice, ChannelType.GuildStageVoice])} vocaux  ·  ${icon("message")} ${count([ChannelType.GuildForum, ChannelType.GuildMedia])} forums  ·  ${icon("file")} ${count([ChannelType.GuildCategory])} catégories`,
          },
          { name: "Rôles", value: `${g.roles.cache.size - 1}`, inline: true },
          { name: "Emojis", value: `${g.emojis.cache.size}`, inline: true },
          { name: "Boosts", value: `${g.premiumSubscriptionCount ?? 0} · niveau ${g.premiumTier === GuildPremiumTier.None ? 0 : g.premiumTier}`, inline: true },
          { name: "Vérification", value: VERIFICATION[g.verificationLevel], inline: true },
          { name: "Filtre de contenu", value: FILTER[g.explicitContentFilter], inline: true },
          { name: "Notifications", value: g.defaultMessageNotifications === GuildDefaultMessageNotifications.AllMessages ? "Tous les messages" : "Mentions seulement", inline: true },
          { name: "A2F modération", value: g.mfaLevel ? "Exigée" : "Non exigée", inline: true },
          { name: "URL personnalisée", value: g.vanityURLCode ? `discord.gg/${g.vanityURLCode}` : "—", inline: true },
        ];
        if (g.features.length) fields.push({ name: "Fonctionnalités", value: g.features.map((f) => `\`${f}\``).join(" ").slice(0, 1500) });
        const banner = g.bannerURL({ size: 1024 }) ?? g.splashURL({ size: 1024 });
        return ctx.cards({
          eyebrow: "Fiche serveur",
          title: g.name,
          description: g.description ?? undefined,
          thumbnail: g.iconURL({ size: 512 }) ?? undefined,
          fields,
          images: banner ? [banner] : undefined,
        });
      },
    },
    {
      name: "channelinfo",
      aliases: ["ci"],
      description: "Informations sur un salon",
      category: "utilitaire",
      level: PermLevel.Admin,
      slash: util,
      options: [{ name: "salon", description: "Salon (par défaut : celui-ci)", type: "channel" }],
      async run(ctx) {
        const ch = ctx.channelArg("salon") ?? ctx.channel;
        const fields = [
          { name: "Type", value: CHANNEL_TYPE[ch.type] ?? String(ch.type), inline: true },
          { name: "Catégorie", value: ch.parent ? ch.parent.name : "—", inline: true },
          { name: "Identifiant", value: `\`${ch.id}\``, inline: true },
          { name: "Créé", value: dated(ch.createdTimestamp ?? Date.now()) },
        ];
        if ("topic" in ch && ch.topic) fields.push({ name: "Sujet", value: ch.topic.slice(0, 1500) });
        if ("rateLimitPerUser" in ch && ch.rateLimitPerUser) fields.push({ name: "Mode lent", value: `${ch.rateLimitPerUser} s`, inline: true });
        if ("nsfw" in ch) fields.push({ name: "NSFW", value: ch.nsfw ? "Oui" : "Non", inline: true });
        if ("rawPosition" in ch) fields.push({ name: "Position", value: `${ch.rawPosition}`, inline: true });
        if (ch.isVoiceBased()) {
          fields.push(
            { name: "Débit", value: `${Math.round(ch.bitrate / 1000)} kbps`, inline: true },
            { name: "Limite", value: ch.userLimit ? `${ch.userLimit}` : "Illimitée", inline: true },
            { name: "Connectés", value: `${ch.members.size}`, inline: true },
          );
        }
        if ("permissionOverwrites" in ch) {
          const ow = ch.permissionOverwrites.cache;
          fields.push({ name: "Permissions spécifiques", value: `${ow.size} · ${"permissionsLocked" in ch && ch.permissionsLocked ? "synchronisées avec la catégorie" : "personnalisées"}` });
        }
        return ctx.cards({ accent: "info", icon: ch.isVoiceBased() ? "voice" : "hash", eyebrow: "Fiche salon", title: ch.name, description: `${ch}`, fields });
      },
    },
    {
      name: "roleinfo",
      aliases: ["ri"],
      description: "Informations sur un rôle",
      category: "utilitaire",
      level: PermLevel.Admin,
      slash: util,
      options: [{ name: "role", description: "Rôle", type: "role", required: true }],
      async run(ctx) {
        const role = ctx.role("role")!;
        return ctx.cards({
          accent: role.colors.primaryColor || "kami",
          icon: "key",
          eyebrow: "Fiche rôle",
          title: role.name,
          description: `${role}`,
          thumbnail: role.iconURL({ size: 256 }) ?? undefined,
          fields: [
            { name: "Couleur", value: `\`${role.hexColor}\``, inline: true },
            { name: "Position", value: `${role.position}`, inline: true },
            { name: "Membres", value: `${role.members.size}`, inline: true },
            { name: "Affiché séparément", value: role.hoist ? "Oui" : "Non", inline: true },
            { name: "Mentionnable", value: role.mentionable ? "Oui" : "Non", inline: true },
            { name: "Intégration", value: role.managed ? "Oui" : "Non", inline: true },
            { name: "Identifiant", value: `\`${role.id}\``, inline: true },
            { name: "Créé", value: ts(role.createdTimestamp, "R"), inline: true },
            { name: "Permissions clés", value: keyPermissions(role.permissions).slice(0, 1500) },
          ],
        });
      },
    },
    {
      name: "alladmin",
      description: "Liste les membres administrateurs du serveur",
      category: "utilitaire",
      level: PermLevel.Admin,
      slash: util,
      async run(ctx) {
        const members = await ctx.guild.members.fetch();
        return listMembers(ctx, "crown", "Administrateurs", [...members.filter((m) => !m.user.bot && m.permissions.has(PermissionFlagsBits.Administrator)).values()]);
      },
    },
    {
      name: "allbot",
      aliases: ["allbots"],
      description: "Liste les bots du serveur",
      category: "utilitaire",
      level: PermLevel.Admin,
      slash: util,
      async run(ctx) {
        const members = await ctx.guild.members.fetch();
        return listMembers(ctx, "server", "Bots", [...members.filter((m) => m.user.bot).values()]);
      },
    },
    {
      name: "allbotadmin",
      description: "Liste les bots administrateurs du serveur",
      category: "utilitaire",
      level: PermLevel.Admin,
      slash: util,
      async run(ctx) {
        const members = await ctx.guild.members.fetch();
        return listMembers(ctx, "shieldAlert", "Bots administrateurs", [...members.filter((m) => m.user.bot && m.permissions.has(PermissionFlagsBits.Administrator)).values()]);
      },
    },
  ];
}
