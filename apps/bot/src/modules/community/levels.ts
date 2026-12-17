import { PermLevel, renderTemplate } from "@kami/core";
import { levels } from "@kami/core/db";
import { AttachmentBuilder, ChannelType, type Guild, type GuildMember, type Message } from "discord.js";
import { and, desc, eq, gt, sql } from "drizzle-orm";
import type { CommandContext } from "../../framework/context";
import type { Kami } from "../../framework/kami";
import type { Command } from "../../framework/types";
import { rankCard } from "../../render/cards";
import { leaderboardCard, type LeaderboardEntry, levelUpCard } from "../../render/community";
import { icon } from "../../ui/icons";
import { inviteLeaderboard } from "./invites";
import { levelFromXp, levelProgress, randomXp } from "./logic";
import { chan, communityCard, onOff, sendableChannel, syncRewards, v2Message } from "./shared";

type LevelRow = typeof levels.$inferSelect;

export function getLevelRow(kami: Kami, guildId: string, userId: string): LevelRow {
  return (
    kami.db.select().from(levels).where(and(eq(levels.guildId, guildId), eq(levels.userId, userId))).get() ?? {
      guildId,
      userId,
      xp: 0,
      level: 0,
      messages: 0,
      voiceSeconds: 0,
      lastXpAt: 0,
    }
  );
}

function saveRow(kami: Kami, row: LevelRow): void {
  kami.db
    .insert(levels)
    .values(row)
    .onConflictDoUpdate({
      target: [levels.guildId, levels.userId],
      set: { xp: row.xp, level: row.level, messages: row.messages, voiceSeconds: row.voiceSeconds, lastXpAt: row.lastXpAt },
    })
    .run();
}

function excluded(kami: Kami, member: GuildMember, channelId: string, parentId: string | null): boolean {
  const s = kami.settings.section(member.guild.id, "levels");
  if (s.ignoredChannels.includes(channelId) || (parentId && s.ignoredChannels.includes(parentId))) return true;
  return s.ignoredRoles.some((id) => member.roles.cache.has(id));
}

async function announce(kami: Kami, member: GuildMember, level: number, fallbackChannelId: string | null): Promise<void> {
  const s = kami.settings.section(member.guild.id, "levels");
  const channel = sendableChannel(member.guild, s.announceChannelId ?? fallbackChannelId);
  if (!channel) return;
  const content = renderTemplate(s.announceMessage, {
    user: member.user.username,
    "user.mention": `<@${member.id}>`,
    "user.tag": member.user.tag,
    level,
  }).slice(0, 2000);
  const image = await levelUpCard({ avatarUrl: member.displayAvatarURL({ extension: "png", size: 256 }), displayName: member.displayName, level }).catch(() => null);
  const fileName = `levelup-${member.id}.png`;
  const cardView = communityCard(kami, member.guild.id, {
    description: `${icon("sparkles")} ${content}`,
    images: image ? [`attachment://${fileName}`] : undefined,
  });
  const files = image ? [new AttachmentBuilder(image, { name: fileName })] : undefined;
  await channel.send(v2Message([cardView], files, [member.id])).catch(() => {});
}

/** Applique un gain d'XP et gère le passage de niveau. Retourne le nouveau niveau. */
export async function grantXp(kami: Kami, member: GuildMember, amount: number, patch: Partial<LevelRow>, announceIn: string | null): Promise<number> {
  const row = getLevelRow(kami, member.guild.id, member.id);
  const xp = Math.max(0, row.xp + amount);
  const level = levelFromXp(xp);
  saveRow(kami, { ...row, ...patch, xp, level });
  if (level !== row.level) {
    if (level > row.level) await announce(kami, member, level, announceIn);
    await syncRewards(kami, member, "level", level);
  }
  return level;
}

export async function onLevelMessage(kami: Kami, message: Message<true>): Promise<void> {
  if (message.author.bot || message.webhookId || !message.member) return;
  const s = kami.settings.section(message.guildId, "levels");
  if (!s.enabled) return;
  const prefix = kami.settings.section(message.guildId, "general").prefix;
  if (message.content.startsWith(prefix)) return;
  const parentId = message.channel.isThread() ? message.channel.parentId : null;
  if (excluded(kami, message.member, message.channelId, parentId)) return;
  const row = getLevelRow(kami, message.guildId, message.author.id);
  const now = Date.now();
  if (now - row.lastXpAt < s.textCooldownSec * 1000) {
    saveRow(kami, { ...row, messages: row.messages + 1 });
    return;
  }
  await grantXp(kami, message.member, randomXp(s.textXpMin, s.textXpMax), { messages: row.messages + 1, lastXpAt: now }, message.channelId);
}

export async function voiceXpTick(kami: Kami): Promise<void> {
  for (const guild of kami.client.guilds.cache.values()) {
    const s = kami.settings.section(guild.id, "levels");
    if (!s.enabled) continue;
    for (const channel of guild.channels.cache.values()) {
      if (channel.type !== ChannelType.GuildVoice && channel.type !== ChannelType.GuildStageVoice) continue;
      if (channel.id === guild.afkChannelId) continue;
      const active = channel.members.filter((m) => !m.user.bot && !m.voice.deaf && !m.voice.mute);
      if (s.voiceRequireOthers && active.size < 2) continue;
      for (const member of active.values()) {
        if (excluded(kami, member, channel.id, channel.parentId)) continue;
        const row = getLevelRow(kami, guild.id, member.id);
        await grantXp(kami, member, s.voiceXpPerMinute, { voiceSeconds: row.voiceSeconds + 60 }, null);
      }
    }
  }
}

function rankPosition(kami: Kami, guildId: string, xp: number): number {
  const row = kami.db
    .select({ n: sql<number>`count(*)` })
    .from(levels)
    .where(and(eq(levels.guildId, guildId), gt(levels.xp, xp)))
    .get();
  return Number(row?.n ?? 0) + 1;
}

export function rankCommand(): Command {
  return {
    name: "rank",
    aliases: ["level", "niveau"],
    description: "Niveau, XP et classement d'un membre",
    category: "communaute",
    level: PermLevel.Public,
    slash: { group: "community" },
    options: [{ name: "membre", description: "Membre (toi par défaut)", type: "user" }],
    async run(ctx) {
      const user = ctx.userArg("membre") ?? ctx.user;
      const member = ctx.guild.members.cache.get(user.id) ?? null;
      const row = getLevelRow(ctx.kami, ctx.guild.id, user.id);
      const p = levelProgress(row.xp);
      const rank = row.xp > 0 ? rankPosition(ctx.kami, ctx.guild.id, row.xp) : null;
      await ctx.defer();
      const image = await rankCard({
        avatarUrl: (member ?? user).displayAvatarURL({ extension: "png", size: 256 }),
        displayName: member?.displayName ?? user.displayName,
        username: user.username,
        level: p.level,
        xpInLevel: p.current,
        xpForNext: p.needed,
        totalXp: row.xp,
        rank,
        messages: row.messages,
        voiceMinutes: Math.floor(row.voiceSeconds / 60),
      });
      const fileName = `rank-${user.id}.png`;
      const disabled = !ctx.kami.settings.section(ctx.guild.id, "levels").enabled;
      return ctx.cards(
        {
          images: [`attachment://${fileName}`],
          body: disabled ? [`${icon("warn")} Le système de niveaux est désactivé sur ce serveur.`] : undefined,
        },
        { files: [new AttachmentBuilder(image, { name: fileName })] },
      );
    },
  };
}

async function entryIdentity(guild: Guild, kami: Kami, userId: string): Promise<{ name: string; avatarUrl: string | null }> {
  const member = guild.members.cache.get(userId);
  if (member) return { name: member.displayName, avatarUrl: member.displayAvatarURL({ extension: "png", size: 128 }) };
  const user = await kami.client.users.fetch(userId).catch(() => null);
  return { name: user?.displayName ?? `Ancien membre ${userId.slice(-4)}`, avatarUrl: user?.displayAvatarURL({ extension: "png", size: 128 }) ?? null };
}

async function leaderboardReply(ctx: CommandContext, kind: "rank" | "invite") {
  await ctx.defer();
  let entries: LeaderboardEntry[];
  let myRank: number | null = null;
  if (kind === "invite") {
    const all = inviteLeaderboard(ctx.kami, ctx.guild.id).filter((b) => b.total > 0);
    const idx = all.findIndex((b) => b.userId === ctx.user.id);
    myRank = idx >= 0 ? idx + 1 : null;
    const board = all.slice(0, 10);
    const top = Math.max(1, board[0]?.total ?? 1);
    entries = await Promise.all(
      board.map(async (b, i) => ({
        rank: i + 1,
        ...(await entryIdentity(ctx.guild, ctx.kami, b.userId)),
        value: b.total.toLocaleString("fr-FR"),
        sub: `${b.counts.normal} arrivées · ${b.counts.left} départs · ${b.counts.fake} faux · ${b.counts.bonus} bonus`,
        ratio: b.total / top,
      })),
    );
  } else {
    const rows = ctx.kami.db.select().from(levels).where(and(eq(levels.guildId, ctx.guild.id), gt(levels.xp, 0))).orderBy(desc(levels.xp)).limit(10).all();
    const me = getLevelRow(ctx.kami, ctx.guild.id, ctx.user.id);
    myRank = me.xp > 0 ? rankPosition(ctx.kami, ctx.guild.id, me.xp) : null;
    const top = Math.max(1, rows[0]?.xp ?? 1);
    entries = await Promise.all(
      rows.map(async (r, i) => ({
        rank: i + 1,
        ...(await entryIdentity(ctx.guild, ctx.kami, r.userId)),
        value: `Niv. ${r.level}`,
        sub: `${r.xp.toLocaleString("fr-FR")} XP · ${r.messages.toLocaleString("fr-FR")} messages`,
        ratio: r.xp / top,
      })),
    );
  }
  const image = await leaderboardCard({
    kanji: kind === "invite" ? "招待" : "番付",
    title: kind === "invite" ? "Classement des invitations" : "Classement des niveaux",
    subtitle: `${ctx.guild.name} · top ${entries.length || 10}`,
    entries,
  });
  const fileName = `top-${kind}.png`;
  const other = `\`${ctx.prefix}top ${kind === "invite" ? "rank" : "invite"}\` pour l'autre classement.`;
  return ctx.cards(
    {
      icon: kind === "invite" ? "userPlus" : "trophy",
      eyebrow: "Classement",
      title: kind === "invite" ? "Top invitations" : "Top niveaux",
      images: [`attachment://${fileName}`],
      body: entries.length
        ? [`-# ${myRank ? `Tu es **#${myRank}** du classement · ` : ""}${other}`]
        : [`${icon("info")} Personne n'apparaît encore dans ce classement.`],
    },
    { files: [new AttachmentBuilder(image, { name: fileName })] },
  );
}

export function topCommand(): Command {
  return {
    name: "top",
    aliases: ["leaderboard", "classement"],
    description: "Classement des invitations ou des niveaux",
    category: "communaute",
    level: PermLevel.Public,
    slash: { group: "community" },
    options: [{ name: "type", description: "Classement", type: "string", choices: [{ name: "rank", value: "rank" }, { name: "invite", value: "invite" }] }],
    async run(ctx) {
      return leaderboardReply(ctx, ctx.string("type") === "invite" ? "invite" : "rank");
    },
  };
}

export function levelsCommand(): Command {
  return {
    name: "levels",
    description: "Configure le système de niveaux",
    category: "communaute",
    level: PermLevel.Owner,
    slash: { group: "community" },
    defaultSubcommand: "config",
    subcommands: [
      {
        name: "config",
        description: "Affiche la configuration",
        async run(ctx) {
          const s = ctx.kami.settings.section(ctx.guild.id, "levels");
          return ctx.cards({
            accent: "community",
            icon: "trophy",
            eyebrow: "Configuration",
            title: "Niveaux",
            description: `${onOff(s.enabled)} · \`${ctx.prefix}levels toggle on/off\``,
            fields: [
              { name: "XP par message", value: `${s.textXpMin}–${s.textXpMax} (délai ${s.textCooldownSec} s)`, inline: true },
              { name: "XP vocale", value: `${s.voiceXpPerMinute}/min${s.voiceRequireOthers ? " (2 personnes min.)" : ""}`, inline: true },
              { name: "Annonces", value: s.announceChannelId ? chan(s.announceChannelId) : "salon du message", inline: true },
              { name: "Cumul des récompenses", value: onOff(s.stackRewards), inline: true },
              { name: "Salons ignorés", value: s.ignoredChannels.map((id) => `<#${id}>`).join(" ") || "*aucun*" },
              { name: "Rôles ignorés", value: s.ignoredRoles.map((id) => `<@&${id}>`).join(" ") || "*aucun*" },
              { name: "Message", value: `\`\`\`${s.announceMessage.slice(0, 900)}\`\`\`` },
            ],
          });
        },
      },
      {
        name: "toggle",
        description: "Active ou désactive les niveaux",
        options: [{ name: "etat", description: "on / off", type: "boolean", required: true }],
        async run(ctx) {
          ctx.kami.settings.patch(ctx.guild.id, "levels", { enabled: ctx.boolean("etat")! });
          return ctx.success(`Niveaux ${ctx.boolean("etat") ? "activés" : "désactivés"}.`);
        },
      },
      {
        name: "channel",
        description: "Salon des annonces (vide = salon du message)",
        options: [{ name: "salon", description: "Salon", type: "channel", channelTypes: [ChannelType.GuildText, ChannelType.GuildAnnouncement] }],
        async run(ctx) {
          const ch = ctx.channelArg("salon");
          ctx.kami.settings.patch(ctx.guild.id, "levels", { announceChannelId: ch?.id ?? null });
          return ctx.success(ch ? `Annonces dans ${ch}.` : "Annonces dans le salon du message.");
        },
      },
      {
        name: "message",
        description: "Message de passage de niveau ({user.mention}, {level})",
        options: [{ name: "texte", description: "Message", type: "string", required: true, rest: true }],
        async run(ctx) {
          ctx.kami.settings.patch(ctx.guild.id, "levels", { announceMessage: ctx.string("texte")!.slice(0, 2000) });
          return ctx.success("Message mis à jour.");
        },
      },
      {
        name: "textxp",
        description: "XP gagnée par message",
        options: [
          { name: "min", description: "XP minimum", type: "integer", required: true, min: 0, max: 1000 },
          { name: "max", description: "XP maximum", type: "integer", required: true, min: 0, max: 1000 },
          { name: "delai", description: "Délai entre deux gains (secondes)", type: "integer", min: 0, max: 3600 },
        ],
        async run(ctx) {
          const patch: Record<string, number> = { textXpMin: ctx.number("min")!, textXpMax: ctx.number("max")! };
          if (ctx.number("delai") !== null) patch.textCooldownSec = ctx.number("delai")!;
          ctx.kami.settings.patch(ctx.guild.id, "levels", patch);
          return ctx.success("XP textuelle mise à jour.");
        },
      },
      {
        name: "voicexp",
        description: "XP gagnée par minute en vocal",
        options: [
          { name: "xp", description: "XP par minute", type: "integer", required: true, min: 0, max: 1000 },
          { name: "seul", description: "Gagner de l'XP seul dans un salon", type: "boolean" },
        ],
        async run(ctx) {
          const patch: Record<string, unknown> = { voiceXpPerMinute: ctx.number("xp")! };
          if (ctx.boolean("seul") !== null) patch.voiceRequireOthers = !ctx.boolean("seul");
          ctx.kami.settings.patch(ctx.guild.id, "levels", patch);
          return ctx.success("XP vocale mise à jour.");
        },
      },
      {
        name: "ignorechannel",
        description: "Ajoute ou retire un salon sans XP",
        options: [{ name: "salon", description: "Salon ou catégorie", type: "channel", required: true }],
        async run(ctx) {
          const ch = ctx.channelArg("salon")!;
          const list = ctx.kami.settings.section(ctx.guild.id, "levels").ignoredChannels;
          const has = list.includes(ch.id);
          ctx.kami.settings.patch(ctx.guild.id, "levels", { ignoredChannels: has ? list.filter((id) => id !== ch.id) : [...list, ch.id] });
          return ctx.success(has ? `${ch} rapporte de nouveau de l'XP.` : `${ch} ne rapporte plus d'XP.`);
        },
      },
      {
        name: "ignorerole",
        description: "Ajoute ou retire un rôle sans XP",
        options: [{ name: "role", description: "Rôle", type: "role", required: true }],
        async run(ctx) {
          const role = ctx.role("role")!;
          const list = ctx.kami.settings.section(ctx.guild.id, "levels").ignoredRoles;
          const has = list.includes(role.id);
          ctx.kami.settings.patch(ctx.guild.id, "levels", { ignoredRoles: has ? list.filter((id) => id !== role.id) : [...list, role.id] });
          return ctx.success(has ? `${role} gagne de nouveau de l'XP.` : `${role} ne gagne plus d'XP.`);
        },
      },
      {
        name: "stack",
        description: "Cumuler les rôles récompenses de niveau",
        options: [{ name: "etat", description: "on / off", type: "boolean", required: true }],
        async run(ctx) {
          ctx.kami.settings.patch(ctx.guild.id, "levels", { stackRewards: ctx.boolean("etat")! });
          return ctx.success(`Cumul des récompenses ${ctx.boolean("etat") ? "activé" : "désactivé"}.`);
        },
      },
    ],
  };
}

export function xpCommand(): Command {
  const memberOpt = { name: "membre", description: "Membre", type: "member" as const, required: true };
  const amountOpt = { name: "nombre", description: "Quantité d'XP", type: "integer" as const, required: true, min: 0, max: 10_000_000 };
  const set = async (ctx: Parameters<NonNullable<Command["run"]>>[0], compute: (current: number) => number) => {
    const member = ctx.memberArg("membre")!;
    const row = getLevelRow(ctx.kami, ctx.guild.id, member.id);
    const level = await grantXp(ctx.kami, member, compute(row.xp) - row.xp, {}, null);
    return ctx.success(`${member} a maintenant **${getLevelRow(ctx.kami, ctx.guild.id, member.id).xp.toLocaleString("fr-FR")} XP** (niveau ${level}).`);
  };
  return {
    name: "xp",
    description: "Modifie l'XP d'un membre",
    category: "communaute",
    level: PermLevel.Owner,
    slash: { group: "community" },
    subcommands: [
      { name: "add", description: "Ajoute de l'XP", options: [memberOpt, amountOpt], run: (ctx) => set(ctx, (c) => c + ctx.number("nombre")!) },
      { name: "remove", description: "Retire de l'XP", options: [memberOpt, amountOpt], run: (ctx) => set(ctx, (c) => Math.max(0, c - ctx.number("nombre")!)) },
      { name: "set", description: "Définit l'XP", options: [memberOpt, amountOpt], run: (ctx) => set(ctx, () => ctx.number("nombre")!) },
      {
        name: "reset",
        description: "Remet à zéro l'XP, les messages et le temps vocal",
        options: [memberOpt],
        async run(ctx) {
          const member = ctx.memberArg("membre")!;
          ctx.kami.db.delete(levels).where(and(eq(levels.guildId, ctx.guild.id), eq(levels.userId, member.id))).run();
          await syncRewards(ctx.kami, member, "level", 0);
          return ctx.success(`Progression de ${member} remise à zéro.`);
        },
      },
    ],
  };
}
