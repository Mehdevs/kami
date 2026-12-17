import { PermLevel } from "@kami/core";
import { ChannelType, type GuildMember, type Role, type VoiceBasedChannel } from "discord.js";
import type { CommandContext } from "../../framework/context";
import type { Command } from "../../framework/types";
import { canManageMember, hasDangerous } from "../../framework/util";

const base = { category: "moderation" as const, slash: { group: "mod" } };
const VOICE = [ChannelType.GuildVoice, ChannelType.GuildStageVoice];

function roleProblem(ctx: CommandContext, role: Role): string | null {
  if (role.managed || role.id === ctx.guild.id) return "Ce rôle est géré par Discord ou une intégration.";
  if (!role.editable) return "Ce rôle est au-dessus du mien : je ne peux pas le gérer.";
  if (ctx.level < PermLevel.Owner) {
    if (hasDangerous(role.permissions)) return "Ce rôle a des permissions dangereuses : permission **Owner** requise.";
    if (ctx.member.roles.highest.comparePositionTo(role) <= 0) return "Ce rôle est au-dessus ou au niveau de ton rôle le plus haut.";
  }
  return null;
}

function memberProblem(ctx: CommandContext, member: GuildMember): string | null {
  if (member.id === ctx.guild.ownerId && ctx.user.id !== member.id) return "Impossible sur le propriétaire du serveur.";
  if (ctx.level < PermLevel.BotOwner && member.id !== ctx.user.id && ctx.member.roles.highest.comparePositionTo(member.roles.highest) <= 0) {
    return "Ce membre a un rôle supérieur ou égal au tien.";
  }
  return null;
}

async function massRole(ctx: CommandContext, add: boolean) {
  const role = ctx.role("role")!;
  const problem = roleProblem(ctx, role);
  if (problem) return ctx.error(problem);
  const targets = [...ctx.guild.members.cache.values()].filter((m) => !m.user.bot && (add ? !m.roles.cache.has(role.id) : m.roles.cache.has(role.id)));
  if (!targets.length) return ctx.info("Aucun membre à modifier.");
  const progress = await ctx.reply({ embeds: [ctx.embed().setDescription(`⏳ ${add ? "Ajout" : "Retrait"} de ${role} : 0/${targets.length}…`)] });
  let done = 0;
  let failed = 0;
  const reason = `Massrole par ${ctx.user.tag}`;
  for (const [i, m] of targets.entries()) {
    const ok = await (add ? m.roles.add(role, reason) : m.roles.remove(role, reason)).then(() => true).catch(() => false);
    if (ok) done++;
    else failed++;
    if ((i + 1) % 25 === 0) {
      const embeds = [ctx.embed().setDescription(`⏳ ${add ? "Ajout" : "Retrait"} de ${role} : ${i + 1}/${targets.length}…`)];
      if (ctx.interaction) await ctx.interaction.editReply({ embeds }).catch(() => {});
      else await progress?.edit({ embeds }).catch(() => {});
    }
  }
  await ctx.kami.logger.log({ guildId: ctx.guild.id, category: "roles", event: add ? "massrole_add" : "massrole_remove", summary: `${ctx.user.tag} : massrole ${add ? "+" : "-"}${role.name} sur ${done} membre(s)`, actorId: ctx.user.id });
  const embeds = [ctx.kami.embeds.success(ctx.guild.id, `${role} ${add ? "ajouté à" : "retiré de"} **${done}** membre(s)${failed ? ` (${failed} échec(s))` : ""}.`)];
  if (ctx.interaction) return ctx.interaction.editReply({ embeds });
  return progress?.edit({ embeds });
}

export function memberCommands(): Command[] {
  const roleOpts = [
    { name: "membre", description: "Membre", type: "member" as const, required: true },
    { name: "role", description: "Rôle", type: "role" as const, required: true },
  ];
  return [
    {
      ...base,
      name: "addrole",
      description: "Donne un rôle à un membre",
      level: PermLevel.Mods,
      options: roleOpts,
      async run(ctx) {
        const member = ctx.memberArg("membre")!;
        const role = ctx.role("role")!;
        const problem = roleProblem(ctx, role) ?? memberProblem(ctx, member);
        if (problem) return ctx.error(problem);
        if (member.roles.cache.has(role.id)) return ctx.error(`${member} a déjà ${role}.`);
        await member.roles.add(role, `Addrole par ${ctx.user.tag}`);
        return ctx.success(`${role} ajouté à ${member}.`);
      },
    },
    {
      ...base,
      name: "delrole",
      aliases: ["removerole"],
      description: "Retire un rôle à un membre",
      level: PermLevel.Mods,
      options: roleOpts,
      async run(ctx) {
        const member = ctx.memberArg("membre")!;
        const role = ctx.role("role")!;
        const problem = roleProblem(ctx, role) ?? memberProblem(ctx, member);
        if (problem) return ctx.error(problem);
        if (!member.roles.cache.has(role.id)) return ctx.error(`${member} n'a pas ${role}.`);
        await member.roles.remove(role, `Delrole par ${ctx.user.tag}`);
        return ctx.success(`${role} retiré à ${member}.`);
      },
    },
    {
      ...base,
      name: "nick",
      aliases: ["rename"],
      description: "Change (ou réinitialise) le pseudo d'un membre",
      level: PermLevel.Admin,
      options: [
        { name: "membre", description: "Membre", type: "member", required: true },
        { name: "pseudo", description: "Nouveau pseudo (vide = réinitialiser)", type: "string", rest: true },
      ],
      async run(ctx) {
        const member = ctx.memberArg("membre")!;
        if (!canManageMember(member)) return ctx.error("Je ne peux pas renommer ce membre.");
        const problem = memberProblem(ctx, member);
        if (problem) return ctx.error(problem);
        const nick = ctx.string("pseudo")?.slice(0, 32) ?? null;
        await member.setNickname(nick, `Nick par ${ctx.user.tag}`);
        return ctx.success(nick ? `${member} s'appelle maintenant **${nick}**.` : `Pseudo de ${member} réinitialisé.`);
      },
    },
    {
      ...base,
      name: "massrole",
      description: "Ajoute ou retire un rôle à tous les membres (hors bots)",
      level: PermLevel.Owner,
      subcommands: [
        { name: "add", description: "Ajoute un rôle à tous les membres", options: [{ name: "role", description: "Rôle", type: "role", required: true }], run: (ctx) => massRole(ctx, true) },
        { name: "remove", aliases: ["del"], description: "Retire un rôle à tous les membres", options: [{ name: "role", description: "Rôle", type: "role", required: true }], run: (ctx) => massRole(ctx, false) },
      ],
    },
    {
      ...base,
      name: "muterole",
      description: "Définit le rôle muet, ou en crée un configuré sur tous les salons",
      level: PermLevel.Admin,
      options: [{ name: "role", description: "Rôle existant à utiliser", type: "role" }],
      async run(ctx) {
        const given = ctx.role("role");
        if (given) {
          ctx.kami.settings.patch(ctx.guild.id, "moderation", { muteRoleId: given.id });
          return ctx.success(`${given} est maintenant le rôle muet. (Méthode actuelle : **${ctx.settings.moderation.muteMode}** — modifiable dans le dashboard.)`);
        }
        const current = ctx.settings.moderation.muteRoleId ? ctx.guild.roles.cache.get(ctx.settings.moderation.muteRoleId) : null;
        if (current) return ctx.info(`Rôle muet actuel : ${current}. Donne un autre rôle pour le remplacer.`);
        await ctx.defer();
        const role = await ctx.guild.roles.create({ name: "Muet", permissions: [], reason: `Rôle muet créé par ${ctx.user.tag}` });
        let n = 0;
        for (const ch of ctx.guild.channels.cache.values()) {
          if (ch.isThread()) continue;
          const ok = await ch.permissionOverwrites
            .edit(role, { SendMessages: false, SendMessagesInThreads: false, CreatePublicThreads: false, CreatePrivateThreads: false, AddReactions: false, Speak: false }, { reason: "Configuration du rôle muet" })
            .then(() => true)
            .catch(() => false);
          if (ok) n++;
        }
        ctx.kami.settings.patch(ctx.guild.id, "moderation", { muteRoleId: role.id });
        return ctx.success(`Rôle ${role} créé et appliqué à ${n} salon(s).`);
      },
    },
    {
      ...base,
      name: "voice",
      description: "Infos vocales et déplacement de membres",
      level: PermLevel.Mods,
      defaultSubcommand: "info",
      subcommands: [
        {
          name: "info",
          description: "Membres actuellement en vocal",
          run(ctx) {
            const channels = ctx.guild.channels.cache.filter((c): c is VoiceBasedChannel => c.isVoiceBased() && c.members.size > 0);
            const total = channels.reduce((n, c) => n + c.members.size, 0);
            const muted = channels.reduce((n, c) => n + c.members.filter((m) => !!m.voice.mute).size, 0);
            const deaf = channels.reduce((n, c) => n + c.members.filter((m) => !!m.voice.deaf).size, 0);
            const streaming = channels.reduce((n, c) => n + c.members.filter((m) => !!m.voice.streaming).size, 0);
            const lines = channels.map((c) => `🔊 <#${c.id}> — ${c.members.size} : ${c.members.map((m) => m.displayName).join(", ").slice(0, 300)}`);
            return ctx.reply({
              embeds: [
                ctx
                  .embed()
                  .setTitle(`🎙️ ${total} membre(s) en vocal`)
                  .setDescription(lines.join("\n") || "Personne en vocal.")
                  .setFooter({ text: `${muted} muet(s) • ${deaf} sourd(s) • ${streaming} en stream` }),
              ],
            });
          },
        },
        {
          name: "move",
          description: "Déplace les membres d'un vocal (ou de tous : `all`) vers un autre",
          level: PermLevel.Owner,
          options: [
            { name: "source", description: "Vocal de départ", type: "channel", channelTypes: VOICE },
            { name: "portee", description: "all = tous les vocaux", type: "string", choices: [{ name: "tous", value: "all" }] },
            { name: "destination", description: "Vocal d'arrivée", type: "channel", required: true, channelTypes: VOICE },
          ],
          async run(ctx) {
            const dest = ctx.channelArg("destination") as VoiceBasedChannel;
            const source = ctx.channelArg("source") as VoiceBasedChannel | null;
            const all = ctx.string("portee") === "all";
            if (!source && !all) return ctx.error("Précise un vocal de départ ou `all`.");
            await ctx.defer();
            const members = all
              ? ctx.guild.members.cache.filter((m) => !!m.voice.channelId && m.voice.channelId !== dest.id)
              : source!.members.filter((m) => m.voice.channelId !== dest.id);
            let n = 0;
            for (const m of members.values()) if (await m.voice.setChannel(dest, `Voice move par ${ctx.user.tag}`).then(() => true).catch(() => false)) n++;
            return ctx.success(`${n} membre(s) déplacé(s) vers <#${dest.id}>.`);
          },
        },
      ],
    },
  ];
}
