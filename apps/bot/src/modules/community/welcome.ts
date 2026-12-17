import { PermLevel, renderTemplate } from "@kami/core";
import { AttachmentBuilder, ChannelType, type GuildMember, type PartialGuildMember, type Role } from "discord.js";
import type { CommandContext } from "../../framework/context";
import type { Kami } from "../../framework/kami";
import type { Command, SubcommandDef } from "../../framework/types";
import { safeDm } from "../../framework/util";
import { welcomeCard } from "../../render/cards";
import { icon } from "../../ui/icons";
import { assignableRoleError, canAssign, chan, communityCard, type InviterInfo, onOff, sendableChannel, templateVars, v2Message } from "./shared";

const TEXT_CHANNELS = [ChannelType.GuildText, ChannelType.GuildAnnouncement];

/**
 * Message du serveur + carte illustrée (cerisier, avatar). Sans « embed », le message part en texte simple,
 * comme le ferait un humain.
 */
async function buildPayload(kami: Kami, member: GuildMember, message: string, useEmbed: boolean, imageUrl: string | null, kind: "welcome" | "leave", mentions: string[]) {
  const text = message.slice(0, 2000);
  if (!useEmbed) return { content: text, allowedMentions: { users: mentions, parse: [] as never[] } };
  const image = await welcomeCard({
    avatarUrl: member.user.displayAvatarURL({ extension: "png", size: 256 }),
    displayName: member.displayName ?? member.user.username,
    guildName: member.guild.name,
    memberCount: member.guild.memberCount,
    kind,
  }).catch(() => null);
  const fileName = `${kind}-${member.id}.png`;
  const images = [image ? `attachment://${fileName}` : null, imageUrl].filter((u): u is string => !!u);
  const view = communityCard(kami, member.guild.id, {
    accent: kind === "welcome" ? "community" : "neutral",
    description: `${icon(kind === "welcome" ? "door" : "leave")} ${text}`,
    images: images.length ? images : undefined,
    timestamp: true,
  });
  return v2Message([view], image ? [new AttachmentBuilder(image, { name: fileName })] : undefined, mentions);
}

export async function sendWelcome(kami: Kami, member: GuildMember, inviter: InviterInfo | null, force = false): Promise<boolean> {
  const s = kami.settings.section(member.guild.id, "welcome");
  if (!s.enabled && !force) return false;
  const vars = templateVars(member, inviter);
  let sent = false;
  const channel = sendableChannel(member.guild, s.channelId);
  if (channel) {
    const payload = await buildPayload(kami, member, renderTemplate(s.message, vars), s.useEmbed, s.imageUrl, "welcome", [member.id]);
    await channel.send(payload).then(() => (sent = true)).catch((err) => kami.log.warn({ err, guildId: member.guild.id }, "Message de bienvenue impossible"));
  }
  if (s.dmEnabled && !member.user.bot) {
    const dm = communityCard(kami, member.guild.id, {
      icon: "door",
      eyebrow: member.guild.name,
      title: "Bienvenue !",
      thumbnail: member.guild.iconURL({ size: 256 }) ?? undefined,
      description: renderTemplate(s.dmMessage, vars).slice(0, 2000),
    });
    sent = (await safeDm(member.user, v2Message([dm]))) || sent;
  }
  return sent;
}

export async function sendLeave(kami: Kami, member: GuildMember | PartialGuildMember, inviter: InviterInfo | null, force = false): Promise<boolean> {
  const s = kami.settings.section(member.guild.id, "leave");
  if ((!s.enabled && !force) || !member.user) return false;
  const channel = sendableChannel(member.guild, s.channelId);
  if (!channel) return false;
  const full = member as GuildMember;
  const payload = await buildPayload(kami, full, renderTemplate(s.message, templateVars(full, inviter)), s.useEmbed, null, "leave", []);
  return channel.send(payload).then(() => true).catch(() => false);
}

export async function applyAutoroles(kami: Kami, member: GuildMember): Promise<void> {
  const s = kami.settings.section(member.guild.id, "welcome");
  const ids = member.user.bot ? s.botAutoroles : s.autoroles;
  const roles = ids.map((id) => member.guild.roles.cache.get(id)).filter((r): r is Role => !!r && canAssign(r));
  if (roles.length) await member.roles.add(roles, "Rôles automatiques").catch((err) => kami.log.warn({ err, guildId: member.guild.id }, "Autorole impossible"));
}

const VARIABLES = "-# Variables : `{user}` `{user.mention}` `{user.tag}` `{user.id}` `{server}` `{memberCount}` `{inviter}` `{inviter.mention}` `{inviter.tag}` `{invites}`";

function configEmbed(ctx: CommandContext, kind: "welcome" | "leave") {
  const s = ctx.kami.settings.get(ctx.guild.id);
  if (kind === "welcome") {
    const w = s.welcome;
    return ctx.cards({
      icon: "door",
      eyebrow: "Configuration",
      title: "Bienvenue",
      description: `${onOff(w.enabled)} · \`${ctx.prefix}welcome test\` pour un aperçu`,
      fields: [
        { name: "Salon", value: chan(w.channelId), inline: true },
        { name: "Carte illustrée", value: onOff(w.useEmbed), inline: true },
        { name: "MP d'accueil", value: onOff(w.dmEnabled), inline: true },
        { name: "Image en plus", value: w.imageUrl ? `[lien](${w.imageUrl})` : "*aucune*", inline: true },
        { name: "Autoroles membres", value: w.autoroles.map((id) => `<@&${id}>`).join(" ") || "*aucun*" },
        { name: "Autoroles bots", value: w.botAutoroles.map((id) => `<@&${id}>`).join(" ") || "*aucun*" },
        { name: "Message", value: `\`\`\`${w.message.slice(0, 1000)}\`\`\`` },
        { name: "Message privé", value: `\`\`\`${w.dmMessage.slice(0, 1000)}\`\`\`` },
      ],
      body: [VARIABLES],
    });
  }
  const l = s.leave;
  return ctx.cards({
    accent: "neutral",
    icon: "leave",
    eyebrow: "Configuration",
    title: "Départs",
    description: `${onOff(l.enabled)} · \`${ctx.prefix}leave test\` pour un aperçu`,
    fields: [
      { name: "Salon", value: chan(l.channelId), inline: true },
      { name: "Carte illustrée", value: onOff(l.useEmbed), inline: true },
      { name: "Message", value: `\`\`\`${l.message.slice(0, 1000)}\`\`\`` },
    ],
    body: [VARIABLES],
  });
}

function sharedSubs(kind: "welcome" | "leave"): SubcommandDef[] {
  return [
    { name: "config", description: "Affiche la configuration", run: (ctx) => configEmbed(ctx, kind) },
    {
      name: "channel",
      description: "Définit le salon",
      options: [{ name: "salon", description: "Salon", type: "channel", required: true, channelTypes: TEXT_CHANNELS }],
      async run(ctx) {
        const ch = ctx.channelArg("salon")!;
        ctx.kami.settings.patch(ctx.guild.id, kind, { channelId: ch.id });
        return ctx.success(`Salon défini : ${ch}`);
      },
    },
    {
      name: "message",
      description: "Définit le message",
      options: [{ name: "texte", description: "Message (variables : {user.mention}, {server}, {memberCount}…)", type: "string", required: true, rest: true }],
      async run(ctx) {
        ctx.kami.settings.patch(ctx.guild.id, kind, { message: ctx.string("texte")!.slice(0, 2000) });
        return ctx.success("Message mis à jour.");
      },
    },
    {
      name: "toggle",
      description: "Active ou désactive",
      options: [{ name: "etat", description: "on / off", type: "boolean", required: true }],
      async run(ctx) {
        const enabled = ctx.boolean("etat")!;
        const s = ctx.kami.settings.section(ctx.guild.id, kind);
        if (enabled && !s.channelId && !(kind === "welcome" && ctx.kami.settings.section(ctx.guild.id, "welcome").dmEnabled)) {
          return ctx.error(`Définis d'abord un salon : \`${ctx.prefix}${kind} channel #salon\`.`);
        }
        ctx.kami.settings.patch(ctx.guild.id, kind, { enabled });
        return ctx.success(`Messages de ${kind === "welcome" ? "bienvenue" : "départ"} ${enabled ? "activés" : "désactivés"}.`);
      },
    },
    {
      name: "embed",
      description: "Carte illustrée (on) ou texte simple (off)",
      options: [{ name: "etat", description: "on / off", type: "boolean", required: true }],
      async run(ctx) {
        ctx.kami.settings.patch(ctx.guild.id, kind, { useEmbed: ctx.boolean("etat")! });
        return ctx.success(`Carte illustrée ${ctx.boolean("etat") ? "activée" : "désactivée"}.`);
      },
    },
    {
      name: "test",
      description: "Simule le message avec toi comme membre",
      async run(ctx) {
        const ok = kind === "welcome" ? await sendWelcome(ctx.kami, ctx.member, null, true) : await sendLeave(ctx.kami, ctx.member, null, true);
        return ok ? ctx.success("Message de test envoyé.") : ctx.error("Rien n'a été envoyé : vérifie le salon et mes permissions.");
      },
    },
  ];
}

export function welcomeCommand(): Command {
  return {
    name: "welcome",
    aliases: ["bienvenue"],
    description: "Configure le message de bienvenue, le MP d'accueil et les rôles automatiques",
    category: "communaute",
    level: PermLevel.Owner,
    slash: { group: "community" },
    defaultSubcommand: "config",
    subcommands: [
      ...sharedSubs("welcome"),
      {
        name: "image",
        description: "Image de l'embed (vide = retirer)",
        options: [{ name: "url", description: "URL de l'image", type: "string" }],
        async run(ctx) {
          const url = ctx.string("url") ?? ctx.message?.attachments.first()?.url ?? null;
          if (url && !/^https?:\/\/\S+$/.test(url)) return ctx.error("URL invalide.");
          ctx.kami.settings.patch(ctx.guild.id, "welcome", { imageUrl: url });
          return ctx.success(url ? "Image définie." : "Image retirée.");
        },
      },
      {
        name: "dm",
        description: "Active le MP de bienvenue et définit son texte",
        options: [
          { name: "etat", description: "on / off", type: "boolean", required: true },
          { name: "texte", description: "Texte du MP", type: "string", rest: true },
        ],
        async run(ctx) {
          const patch: Record<string, unknown> = { dmEnabled: ctx.boolean("etat")! };
          if (ctx.string("texte")) patch.dmMessage = ctx.string("texte")!.slice(0, 2000);
          ctx.kami.settings.patch(ctx.guild.id, "welcome", patch);
          return ctx.success(`MP de bienvenue ${ctx.boolean("etat") ? "activé" : "désactivé"}.`);
        },
      },
      {
        name: "autorole",
        description: "Gère les rôles donnés automatiquement à l'arrivée",
        options: [
          {
            name: "action",
            description: "Action",
            type: "string",
            required: true,
            choices: [
              { name: "add", value: "add" },
              { name: "remove", value: "remove" },
              { name: "list", value: "list" },
            ],
          },
          { name: "role", description: "Rôle", type: "role" },
          { name: "cible", description: "Membres ou bots", type: "string", choices: [{ name: "membres", value: "members" }, { name: "bots", value: "bots" }] },
        ],
        async run(ctx) {
          const s = ctx.kami.settings.section(ctx.guild.id, "welcome");
          const key = ctx.string("cible") === "bots" ? "botAutoroles" : "autoroles";
          const action = ctx.string("action");
          if (action === "list") {
            return ctx.cards({
              icon: "users",
              eyebrow: "Bienvenue",
              title: "Rôles automatiques",
              fields: [
                { name: "Membres", value: s.autoroles.map((id) => `<@&${id}>`).join(" ") || "*aucun*" },
                { name: "Bots", value: s.botAutoroles.map((id) => `<@&${id}>`).join(" ") || "*aucun*" },
              ],
            });
          }
          const role = ctx.role("role");
          if (!role) return ctx.error("Précise un rôle.");
          const current = s[key];
          if (action === "add") {
            const err = assignableRoleError(ctx.guild, role);
            if (err) return ctx.error(err);
            if (current.includes(role.id)) return ctx.error(`${role} est déjà un autorole.`);
            ctx.kami.settings.patch(ctx.guild.id, "welcome", { [key]: [...current, role.id] });
            return ctx.success(`${role} ajouté aux autoroles (${key === "autoroles" ? "membres" : "bots"}).`);
          }
          if (!current.includes(role.id)) return ctx.error(`${role} n'est pas un autorole.`);
          ctx.kami.settings.patch(ctx.guild.id, "welcome", { [key]: current.filter((id) => id !== role.id) });
          return ctx.success(`${role} retiré des autoroles.`);
        },
      },
    ],
  };
}

export function leaveCommand(): Command {
  return {
    name: "leave",
    aliases: ["depart"],
    description: "Configure le message de départ",
    category: "communaute",
    level: PermLevel.Owner,
    slash: { group: "community" },
    defaultSubcommand: "config",
    subcommands: sharedSubs("leave"),
  };
}
