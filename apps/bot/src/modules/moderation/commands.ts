import { formatDuration, PermLevel } from "@kami/core";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, type EmbedBuilder } from "discord.js";
import { cid } from "../../framework/components";
import type { CommandContext } from "../../framework/context";
import type { Kami } from "../../framework/kami";
import type { Command } from "../../framework/types";
import { chunkText, ts } from "../../framework/util";
import * as svc from "./service";

export async function act(ctx: CommandContext, fn: () => Promise<svc.ActResult | string>): Promise<unknown> {
  try {
    const res = await fn();
    return ctx.success(typeof res === "string" ? res : res.message);
  } catch (err) {
    if (err instanceof svc.ModerationError) return ctx.error(err.message);
    throw err;
  }
}

const base = { category: "moderation" as const, slash: { group: "mod" } };

export const PAGE_SIZE = 10;

export function sanctionsPage(kami: Kami, guildId: string, userId: string, page: number, invokerId: string): { embeds: EmbedBuilder[]; components: ActionRowBuilder<ButtonBuilder>[] } {
  const rows = svc.sanctionsOf(kami, guildId, userId);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const p = Math.min(Math.max(0, page), pages - 1);
  const lines = rows.slice(p * PAGE_SIZE, (p + 1) * PAGE_SIZE).map((r) => {
    const state = r.revokedAt ? "révoqué" : r.active ? "actif" : "terminé";
    return `**#${r.id}** • ${svc.TYPE_LABEL[r.type]} • ${ts(r.createdAt, "d")} • <@${r.moderatorId}> • *${state}*${r.durationMs ? ` • ${formatDuration(r.durationMs)}` : ""}\n↳ ${r.reason ?? "Aucune raison"}`;
  });
  const warns = svc.activeWarnCount(kami, guildId, userId);
  const embed = kami.embeds
    .base(guildId)
    .setTitle(`Sanctions de ${kami.client.users.cache.get(userId)?.tag ?? userId}`)
    .setDescription(lines.join("\n") || "Aucune sanction.")
    .setFooter({ text: `Page ${p + 1}/${pages} • ${rows.length} sanction(s) • ${warns} warn(s) actif(s)` });
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(cid("mod", "sanc", userId, p - 1, invokerId)).setLabel("◀").setStyle(ButtonStyle.Secondary).setDisabled(p === 0),
    new ButtonBuilder().setCustomId(cid("mod", "sanc", userId, p + 1, invokerId)).setLabel("▶").setStyle(ButtonStyle.Secondary).setDisabled(p >= pages - 1),
  );
  return { embeds: [embed], components: pages > 1 ? [row] : [] };
}

const allChoice = [{ name: "tous", value: "all" }];

export function sanctionCommands(): Command[] {
  return [
    {
      ...base,
      name: "warn",
      description: "Avertissements : ajout, liste, retrait",
      level: PermLevel.Mods,
      defaultSubcommand: "add",
      subcommands: [
        {
          name: "add",
          description: "Avertit un membre",
          options: [
            { name: "membre", description: "Membre", type: "member", required: true },
            { name: "raison", description: "Raison", type: "string", required: true, rest: true },
          ],
          run: (ctx) => act(ctx, () => svc.warn(ctx.kami, { guild: ctx.guild, targetId: ctx.memberArg("membre")!.id, moderatorId: ctx.user.id, reason: ctx.string("raison"), source: "command" })),
        },
        {
          name: "list",
          description: "Liste les avertissements d'un membre",
          options: [{ name: "membre", description: "Membre", type: "user", required: true }],
          run: (ctx) => {
            const user = ctx.userArg("membre")!;
            const warns = svc.sanctionsOf(ctx.kami, ctx.guild.id, user.id).filter((s) => s.type === "warn");
            const lines = warns.map((w) => `**#${w.id}** • ${ts(w.createdAt, "d")} • <@${w.moderatorId}>${w.active ? "" : " • *retiré*"}\n↳ ${w.reason ?? "—"}`);
            return ctx.reply({ embeds: [ctx.embed().setTitle(`Avertissements de ${user.tag}`).setDescription(chunkText(lines)[0] ?? "Aucun avertissement.")] });
          },
        },
        {
          name: "remove",
          aliases: ["del"],
          description: "Retire un avertissement (par numéro de cas)",
          level: PermLevel.Admin,
          options: [{ name: "cas", description: "Numéro du cas", type: "integer", required: true, min: 1 }],
          run: (ctx) => act(ctx, () => svc.revokeSanction(ctx.kami, ctx.guild, ctx.number("cas")!, ctx.user.id)),
        },
        {
          name: "clear",
          description: "Retire tous les avertissements d'un membre",
          level: PermLevel.Admin,
          options: [{ name: "membre", description: "Membre", type: "user", required: true }],
          run: (ctx) => {
            const user = ctx.userArg("membre")!;
            return ctx.success(`${svc.clearWarns(ctx.kami, ctx.guild.id, user.id, ctx.user.id)} avertissement(s) retiré(s) à **${user.tag}**.`);
          },
        },
      ],
    },
    {
      ...base,
      name: "mute",
      aliases: ["tempmute", "timeout", "to"],
      description: "Rend un membre muet (exclusion temporaire ou rôle muet)",
      level: PermLevel.Mods,
      options: [
        { name: "membre", description: "Membre", type: "member", required: true },
        { name: "duree", description: "Durée", type: "duration" },
        { name: "raison", description: "Raison", type: "string", rest: true },
      ],
      run: (ctx) =>
        act(ctx, () => svc.mute(ctx.kami, { guild: ctx.guild, targetId: ctx.memberArg("membre")!.id, moderatorId: ctx.user.id, durationMs: ctx.duration("duree"), reason: ctx.string("raison"), source: "command" })),
    },
    {
      ...base,
      name: "unmute",
      aliases: ["untimeout"],
      description: "Retire le mute d'un membre (ou de tous : `unmute all`)",
      level: PermLevel.Mods,
      options: [
        { name: "membre", description: "Membre", type: "member" },
        { name: "portee", description: "all = tous les membres muets", type: "string", choices: allChoice },
        { name: "raison", description: "Raison", type: "string", rest: true },
      ],
      async run(ctx) {
        if (ctx.string("portee") === "all") {
          if (ctx.level < PermLevel.Admin) return ctx.error("`unmute all` nécessite la permission **Admin**.");
          await ctx.defer();
          let n = 0;
          for (const member of ctx.guild.members.cache.values()) {
            const roleId = ctx.settings.moderation.muteRoleId;
            if (!member.isCommunicationDisabled() && !(roleId && member.roles.cache.has(roleId))) continue;
            try {
              await svc.unmute(ctx.kami, { guild: ctx.guild, targetId: member.id, moderatorId: ctx.user.id, reason: "unmute all", source: "command" });
              n++;
            } catch {}
          }
          return ctx.success(`${n} membre(s) démuté(s).`);
        }
        const member = ctx.memberArg("membre");
        if (!member) return ctx.error("Précise un membre ou `all`.");
        return act(ctx, () => svc.unmute(ctx.kami, { guild: ctx.guild, targetId: member.id, moderatorId: ctx.user.id, reason: ctx.string("raison"), source: "command" }));
      },
    },
    {
      ...base,
      name: "mutelist",
      description: "Liste les membres actuellement muets",
      level: PermLevel.Mods,
      run(ctx) {
        const roleId = ctx.settings.moderation.muteRoleId;
        const lines = ctx.guild.members.cache
          .filter((m) => m.isCommunicationDisabled() || (!!roleId && m.roles.cache.has(roleId)))
          .map((m) => `<@${m.id}> (${m.user.tag}) — ${m.isCommunicationDisabled() ? `fin ${ts(m.communicationDisabledUntilTimestamp!, "R")}` : "rôle muet"}`);
        return ctx.reply({ embeds: [ctx.embed().setTitle(`Membres muets (${lines.length})`).setDescription(chunkText(lines)[0] ?? "Personne n'est muet.")] });
      },
    },
    {
      ...base,
      name: "kick",
      description: "Expulse un membre",
      level: PermLevel.Mods,
      options: [
        { name: "membre", description: "Membre", type: "member", required: true },
        { name: "raison", description: "Raison", type: "string", rest: true },
      ],
      run: (ctx) => act(ctx, () => svc.kick(ctx.kami, { guild: ctx.guild, targetId: ctx.memberArg("membre")!.id, moderatorId: ctx.user.id, reason: ctx.string("raison"), source: "command" })),
    },
    {
      ...base,
      name: "ban",
      aliases: ["tempban"],
      description: "Bannit un utilisateur (durée optionnelle = ban temporaire)",
      level: PermLevel.Mods,
      options: [
        { name: "utilisateur", description: "Utilisateur (mention ou ID)", type: "user", required: true },
        { name: "duree", description: "Durée (ban temporaire)", type: "duration" },
        { name: "jours", description: "Jours de messages à supprimer (0-7)", type: "integer", min: 0, max: 7 },
        { name: "raison", description: "Raison", type: "string", rest: true },
      ],
      run: (ctx) =>
        act(ctx, () =>
          svc.ban(ctx.kami, {
            guild: ctx.guild,
            targetId: ctx.userArg("utilisateur")!.id,
            moderatorId: ctx.user.id,
            durationMs: ctx.duration("duree"),
            deleteMessageSeconds: (ctx.number("jours") ?? 0) * 86_400,
            reason: ctx.string("raison"),
            source: "command",
          }),
        ),
    },
    {
      ...base,
      name: "unban",
      description: "Débannit un utilisateur (ou tous : `unban all`)",
      level: PermLevel.Mods,
      options: [
        { name: "utilisateur", description: "ID de l'utilisateur", type: "user" },
        { name: "portee", description: "all = tous les bannis", type: "string", choices: allChoice },
        { name: "raison", description: "Raison", type: "string", rest: true },
      ],
      async run(ctx) {
        if (ctx.string("portee") === "all") {
          if (ctx.level < PermLevel.Owner) return ctx.error("`unban all` nécessite la permission **Owner**.");
          await ctx.defer();
          const bans = await ctx.guild.bans.fetch();
          let n = 0;
          for (const b of bans.values()) {
            if (ctx.kami.perms.isBlacklisted(b.user.id)) continue;
            if (await ctx.guild.bans.remove(b.user.id, `${ctx.user.tag} : unban all`).then(() => true).catch(() => false)) n++;
          }
          await ctx.kami.logger.log({ guildId: ctx.guild.id, category: "moderation", event: "unban_all", summary: `${ctx.user.tag} a débanni ${n} utilisateur(s) (unban all)`, actorId: ctx.user.id });
          return ctx.success(`${n}/${bans.size} utilisateur(s) débanni(s) (les blacklist restent bannis).`);
        }
        const user = ctx.userArg("utilisateur");
        if (!user) return ctx.error("Précise un ID ou `all`.");
        return act(ctx, () => svc.unban(ctx.kami, { guild: ctx.guild, targetId: user.id, moderatorId: ctx.user.id, reason: ctx.string("raison"), source: "command" }));
      },
    },
    {
      ...base,
      name: "banlist",
      description: "Liste des bannis du serveur",
      level: PermLevel.Mods,
      async run(ctx) {
        await ctx.defer();
        const bans = await ctx.guild.bans.fetch();
        const lines = bans.map((b) => `**${b.user.tag}** (\`${b.user.id}\`)${b.reason ? ` — ${b.reason.slice(0, 80)}` : ""}`);
        return ctx.reply({ embeds: [ctx.embed().setTitle(`Bannis (${bans.size})`).setDescription(chunkText(lines)[0] ?? "Aucun banni.")] });
      },
    },
    {
      ...base,
      name: "sanctions",
      aliases: ["cases", "historique"],
      description: "Historique des sanctions d'un membre",
      level: PermLevel.Mods,
      options: [{ name: "membre", description: "Membre ou ID", type: "user", required: true }],
      run: (ctx) => ctx.reply(sanctionsPage(ctx.kami, ctx.guild.id, ctx.userArg("membre")!.id, 0, ctx.user.id)),
    },
    {
      ...base,
      name: "derank",
      description: "Retire tous les rôles d'un membre",
      level: PermLevel.Owner,
      options: [
        { name: "membre", description: "Membre", type: "member", required: true },
        { name: "raison", description: "Raison", type: "string", rest: true },
      ],
      run: (ctx) => act(ctx, () => svc.derank(ctx.kami, { guild: ctx.guild, targetId: ctx.memberArg("membre")!.id, moderatorId: ctx.user.id, reason: ctx.string("raison"), source: "command" })),
    },
  ];
}
