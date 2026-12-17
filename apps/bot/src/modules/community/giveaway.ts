import { formatDuration, PermLevel } from "@kami/core";
import { giveawayEntries, giveaways, type GiveawayRequirements } from "@kami/core/db";
import { ActionRowBuilder, ButtonBuilder, type ButtonInteraction, ButtonStyle, ChannelType, type Guild, type GuildMember } from "discord.js";
import { and, eq, lte } from "drizzle-orm";
import { cid } from "../../framework/components";
import type { Kami } from "../../framework/kami";
import type { Command } from "../../framework/types";
import { ts } from "../../framework/util";
import { icon, iconEmoji } from "../../ui/icons";
import { inviteTotalOf } from "./invites";
import { getLevelRow } from "./levels";
import { drawWinners, parsePrizeFlags } from "./logic";
import { communityCard, ephemeralNote, sendableChannel, upgradePayload, v2Message } from "./shared";

type GiveawayRow = typeof giveaways.$inferSelect;

const pendingRefresh = new Map<number, NodeJS.Timeout>();

function requirementsText(r: GiveawayRequirements): string[] {
  const parts: string[] = [];
  if (r.roleId) parts.push(`${icon("key")} Rôle <@&${r.roleId}>`);
  if (r.minLevel) parts.push(`${icon("trophy")} Niveau ${r.minLevel} minimum`);
  if (r.minInvites) parts.push(`${icon("userPlus")} ${r.minInvites} invitation${r.minInvites > 1 ? "s" : ""} minimum`);
  if (r.minAccountAgeDays) parts.push(`${icon("clock")} Compte de plus de ${r.minAccountAgeDays} jour${r.minAccountAgeDays > 1 ? "s" : ""}`);
  return parts;
}

function entryCount(kami: Kami, id: number): number {
  return kami.db.select().from(giveawayEntries).where(eq(giveawayEntries.giveawayId, id)).all().length;
}

function plural(n: number, word: string): string {
  return `${n.toLocaleString("fr-FR")} ${word}${n > 1 ? "s" : ""}`;
}

function render(kami: Kami, g: GiveawayRow) {
  const count = entryCount(kami, g.id);
  const req = requirementsText(g.requirements);
  const button = new ButtonBuilder()
    .setCustomId(cid("gw", "join", g.id))
    .setLabel(g.ended ? "Terminé" : "Participer")
    .setEmoji(iconEmoji(g.ended ? "clock" : "party"))
    .setStyle(g.ended ? ButtonStyle.Secondary : ButtonStyle.Success)
    .setDisabled(g.ended);
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(button);
  const view = g.ended
    ? communityCard(kami, g.guildId, {
        accent: "neutral",
        icon: "gift",
        eyebrow: `Giveaway #${g.id} · terminé`,
        title: g.prize,
        description: g.winnerIds.length
          ? `${icon("trophy")} **${g.winnerIds.length > 1 ? "Gagnants" : "Gagnant"}** · ${g.winnerIds.map((id) => `<@${id}>`).join(", ")}`
          : `${icon("info")} Aucun participant valide.`,
        fields: [
          { name: "Fin", value: ts(g.endsAt, "f"), inline: true },
          { name: "Participants", value: String(count), inline: true },
          { name: "Organisé par", value: `<@${g.hostId}>`, inline: true },
        ],
        rows: [row],
      })
    : communityCard(kami, g.guildId, {
        icon: "gift",
        eyebrow: `Giveaway #${g.id}`,
        title: g.prize,
        description: `${icon("timer")} Fin ${ts(g.endsAt, "R")} · ${ts(g.endsAt, "f")}`,
        fields: [
          { name: "À gagner", value: plural(g.winnersCount, "gagnant"), inline: true },
          { name: "Participants", value: `**${count}**`, inline: true },
          { name: "Organisé par", value: `<@${g.hostId}>`, inline: true },
        ],
        body: req.length ? [`-# CONDITIONS\n${req.join("\n")}`] : undefined,
        rows: [row],
      });
  return v2Message([view]);
}

async function editMessage(kami: Kami, g: GiveawayRow): Promise<void> {
  if (!g.messageId) return;
  const guild = kami.client.guilds.cache.get(g.guildId);
  const channel = guild?.channels.cache.get(g.channelId);
  if (!channel?.isTextBased()) return;
  const msg = await channel.messages.fetch(g.messageId).catch(() => null);
  if (!msg) return;
  await msg.edit(upgradePayload(msg, render(kami, g))).catch((err) => kami.log.debug({ err, giveawayId: g.id }, "Mise à jour du giveaway impossible"));
}

function scheduleRefresh(kami: Kami, id: number): void {
  if (pendingRefresh.has(id)) return;
  pendingRefresh.set(
    id,
    setTimeout(() => {
      pendingRefresh.delete(id);
      const g = kami.db.select().from(giveaways).where(eq(giveaways.id, id)).get();
      if (g && !g.ended) void editMessage(kami, g);
    }, 5000),
  );
}

async function unmetRequirement(kami: Kami, member: GuildMember, r: GiveawayRequirements): Promise<string | null> {
  if (r.roleId && !member.roles.cache.has(r.roleId)) return `il faut le rôle <@&${r.roleId}>`;
  if (r.minLevel && getLevelRow(kami, member.guild.id, member.id).level < r.minLevel) return `il faut être niveau ${r.minLevel} minimum`;
  if (r.minInvites && inviteTotalOf(kami, member.guild.id, member.id) < r.minInvites) return `il faut ${r.minInvites} invitation(s) minimum`;
  if (r.minAccountAgeDays && Date.now() - member.user.createdTimestamp < r.minAccountAgeDays * 86_400_000) return `ton compte doit avoir plus de ${r.minAccountAgeDays} jour(s)`;
  return null;
}

export interface CreateGiveawayInput {
  channelId: string;
  prize: string;
  winners: number;
  durationMs: number;
  hostId: string;
  requirements: GiveawayRequirements;
}

export async function createGiveaway(kami: Kami, guild: Guild, input: CreateGiveawayInput): Promise<GiveawayRow> {
  const channel = sendableChannel(guild, input.channelId);
  if (!channel) throw new Error("Salon introuvable ou je ne peux pas y écrire.");
  if (input.durationMs < 10_000) throw new Error("Durée minimale : 10 secondes.");
  if (input.durationMs > 90 * 86_400_000) throw new Error("Durée maximale : 90 jours.");
  const requirements = Object.fromEntries(Object.entries(input.requirements).filter(([, v]) => v !== undefined && v !== null && v !== 0)) as GiveawayRequirements;
  const row = kami.db
    .insert(giveaways)
    .values({
      guildId: guild.id,
      channelId: channel.id,
      prize: input.prize.slice(0, 200),
      winnersCount: input.winners,
      hostId: input.hostId,
      endsAt: Date.now() + input.durationMs,
      requirements,
    })
    .returning()
    .get();
  try {
    const msg = await channel.send(render(kami, row));
    kami.db.update(giveaways).set({ messageId: msg.id }).where(eq(giveaways.id, row.id)).run();
    return { ...row, messageId: msg.id };
  } catch (err) {
    kami.db.delete(giveaways).where(eq(giveaways.id, row.id)).run();
    throw err;
  }
}

async function validEntrants(kami: Kami, g: GiveawayRow, exclude: string[] = []): Promise<string[]> {
  const guild = kami.client.guilds.cache.get(g.guildId);
  if (!guild) return [];
  const ids = kami.db.select().from(giveawayEntries).where(eq(giveawayEntries.giveawayId, g.id)).all().map((e) => e.userId).filter((id) => !exclude.includes(id));
  const valid: string[] = [];
  for (const id of ids) {
    const member = guild.members.cache.get(id) ?? (await guild.members.fetch(id).catch(() => null));
    if (member && !(await unmetRequirement(kami, member, g.requirements))) valid.push(id);
  }
  return valid;
}

async function announceWinners(kami: Kami, g: GiveawayRow, winners: string[], reroll: boolean): Promise<void> {
  const guild = kami.client.guilds.cache.get(g.guildId);
  const channel = guild ? sendableChannel(guild, g.channelId) : null;
  if (!channel) return;
  const link = g.messageId ? `https://discord.com/channels/${g.guildId}/${g.channelId}/${g.messageId}` : null;
  const view = winners.length
    ? communityCard(kami, g.guildId, {
        icon: "party",
        eyebrow: reroll ? `Giveaway #${g.id} · nouveau tirage` : `Giveaway #${g.id} · résultats`,
        title: "Félicitations !",
        description: `${winners.map((id) => `<@${id}>`).join(", ")} ${winners.length > 1 ? "remportent" : "remporte"} **${g.prize}**.`,
        body: link ? [`-# [Voir le giveaway](${link}) · contacte <@${g.hostId}> pour récupérer ton lot`] : undefined,
      })
    : communityCard(kami, g.guildId, {
        accent: "neutral",
        icon: "info",
        eyebrow: `Giveaway #${g.id}`,
        title: "Pas de gagnant",
        description: `Aucun participant valide pour **${g.prize}**.${link ? ` [Voir le giveaway](${link})` : ""}`,
      });
  await channel.send(v2Message([view], undefined, winners)).catch(() => {});
}

export async function endGiveaway(kami: Kami, id: number): Promise<string[]> {
  const g = kami.db.select().from(giveaways).where(eq(giveaways.id, id)).get();
  if (!g) throw new Error(`Giveaway #${id} introuvable.`);
  if (g.ended) throw new Error(`Le giveaway #${id} est déjà terminé.`);
  const winners = drawWinners(await validEntrants(kami, g), g.winnersCount);
  const ended = { ...g, ended: true, winnerIds: winners, endsAt: Math.min(g.endsAt, Date.now()) };
  kami.db.update(giveaways).set({ ended: true, winnerIds: winners, endsAt: ended.endsAt }).where(eq(giveaways.id, id)).run();
  await editMessage(kami, ended);
  await announceWinners(kami, ended, winners, false);
  await kami.logger.log({
    guildId: g.guildId,
    category: "bot",
    event: "giveaway_end",
    summary: `Giveaway #${g.id} « ${g.prize} » terminé — gagnant(s) : ${winners.map((w) => `<@${w}>`).join(", ") || "aucun"}`,
    channelId: g.channelId,
    data: { giveawayId: g.id, winners },
  });
  return winners;
}

export async function rerollGiveaway(kami: Kami, id: number, count?: number): Promise<string[]> {
  const g = kami.db.select().from(giveaways).where(eq(giveaways.id, id)).get();
  if (!g) throw new Error(`Giveaway #${id} introuvable.`);
  if (!g.ended) throw new Error(`Le giveaway #${id} n'est pas encore terminé.`);
  let pool = await validEntrants(kami, g, g.winnerIds);
  if (!pool.length) pool = await validEntrants(kami, g);
  const winners = drawWinners(pool, count ?? g.winnersCount);
  const updated = { ...g, winnerIds: winners };
  kami.db.update(giveaways).set({ winnerIds: winners }).where(eq(giveaways.id, id)).run();
  await editMessage(kami, updated);
  await announceWinners(kami, updated, winners, true);
  return winners;
}

export async function endDueGiveaways(kami: Kami): Promise<void> {
  const due = kami.db.select().from(giveaways).where(and(eq(giveaways.ended, false), lte(giveaways.endsAt, Date.now()))).all();
  for (const g of due) {
    if (!kami.client.guilds.cache.has(g.guildId)) continue;
    await endGiveaway(kami, g.id).catch((err) => kami.log.warn({ err, giveawayId: g.id }, "Fin de giveaway impossible"));
  }
}

export async function onGiveawayButton(kami: Kami, interaction: ButtonInteraction<"cached">, args: string[]): Promise<void> {
  const id = Number(args[1]);
  const g = kami.db.select().from(giveaways).where(eq(giveaways.id, id)).get();
  if (!g || g.ended || g.endsAt <= Date.now()) {
    await interaction.reply(ephemeralNote("info", "Ce giveaway est terminé."));
    return;
  }
  const where = and(eq(giveawayEntries.giveawayId, id), eq(giveawayEntries.userId, interaction.user.id));
  const existing = kami.db.select().from(giveawayEntries).where(where).get();
  if (existing) {
    kami.db.delete(giveawayEntries).where(where).run();
    await interaction.reply(ephemeralNote("info", "Tu ne participes plus à ce giveaway."));
  } else {
    const unmet = await unmetRequirement(kami, interaction.member, g.requirements);
    if (unmet) {
      await interaction.reply(ephemeralNote("error", `Impossible de participer : ${unmet}.`));
      return;
    }
    kami.db.insert(giveawayEntries).values({ giveawayId: id, userId: interaction.user.id }).onConflictDoNothing().run();
    await interaction.reply(ephemeralNote("success", `Participation enregistrée ! Tirage ${ts(g.endsAt, "R")}. Reclique pour te retirer.`));
  }
  scheduleRefresh(kami, id);
}

export function giveawayCommand(): Command {
  return {
    name: "giveaway",
    aliases: ["gw"],
    description: "Crée et gère des giveaways",
    category: "communaute",
    level: PermLevel.Owner,
    flag: "giveaway",
    slash: { group: "community" },
    defaultSubcommand: "list",
    subcommands: [
      {
        name: "create",
        aliases: ["start"],
        description: "Lance un giveaway (préfixe : --role @r --level 5 --invites 3 --age 7, #salon à la fin)",
        options: [
          { name: "duree", description: "Durée", type: "duration", required: true },
          { name: "gagnants", description: "Nombre de gagnants", type: "integer", required: true, min: 1, max: 50 },
          { name: "prix", description: "Lot à gagner", type: "string", required: true, rest: true },
          { name: "salon", description: "Salon (par défaut : ici)", type: "channel", channelTypes: [ChannelType.GuildText, ChannelType.GuildAnnouncement] },
          { name: "role", description: "Rôle requis", type: "role" },
          { name: "niveau", description: "Niveau minimum", type: "integer", min: 1, max: 1000 },
          { name: "invitations", description: "Invitations minimum", type: "integer", min: 1, max: 100000 },
          { name: "age", description: "Âge minimum du compte (jours)", type: "integer", min: 1, max: 3650 },
        ],
        async run(ctx) {
          const flags = parsePrizeFlags(ctx.string("prix")!);
          if (!flags.prize) return ctx.error("Précise le lot à gagner.");
          const channelId = ctx.channelArg("salon")?.id ?? flags.channelId ?? ctx.channel.id;
          const g = await createGiveaway(ctx.kami, ctx.guild, {
            channelId,
            prize: flags.prize,
            winners: ctx.number("gagnants")!,
            durationMs: ctx.duration("duree")!,
            hostId: ctx.user.id,
            requirements: {
              roleId: ctx.role("role")?.id ?? flags.roleId,
              minLevel: ctx.number("niveau") ?? flags.minLevel,
              minInvites: ctx.number("invitations") ?? flags.minInvites,
              minAccountAgeDays: ctx.number("age") ?? flags.minAccountAgeDays,
            },
          });
          const link = g.messageId ? ` · [voir](https://discord.com/channels/${g.guildId}/${g.channelId}/${g.messageId})` : "";
          return ctx.success(`Giveaway **#${g.id}** lancé dans <#${g.channelId}> pour ${formatDuration(ctx.duration("duree")!)}${link}.`, true);
        },
      },
      {
        name: "end",
        description: "Termine un giveaway maintenant",
        options: [{ name: "id", description: "Numéro du giveaway", type: "integer", required: true, min: 1 }],
        async run(ctx) {
          const winners = await endGiveaway(ctx.kami, ctx.number("id")!);
          return ctx.success(`Giveaway #${ctx.number("id")} terminé (${winners.length} gagnant(s)).`, true);
        },
      },
      {
        name: "reroll",
        description: "Tire de nouveaux gagnants",
        options: [
          { name: "id", description: "Numéro du giveaway", type: "integer", required: true, min: 1 },
          { name: "gagnants", description: "Nombre de gagnants", type: "integer", min: 1, max: 50 },
        ],
        async run(ctx) {
          const winners = await rerollGiveaway(ctx.kami, ctx.number("id")!, ctx.number("gagnants") ?? undefined);
          return ctx.success(`Nouveau tirage : ${winners.map((w) => `<@${w}>`).join(", ") || "aucun participant valide"}.`, true);
        },
      },
      {
        name: "list",
        description: "Giveaways en cours",
        async run(ctx) {
          const rows = ctx.kami.db.select().from(giveaways).where(and(eq(giveaways.guildId, ctx.guild.id), eq(giveaways.ended, false))).all();
          const lines = rows.map(
            (g) =>
              `**#${g.id}** · ${g.prize}\n-# <#${g.channelId}> · fin ${ts(g.endsAt, "R")} · ${plural(entryCount(ctx.kami, g.id), "participant")} · ${plural(g.winnersCount, "gagnant")}`,
          );
          return ctx.cards({
            icon: "gift",
            eyebrow: "Communauté",
            title: "Giveaways en cours",
            body: [lines.join("\n") || `${icon("info")} Aucun giveaway en cours. \`${ctx.prefix}giveaway create <durée> <gagnants> <lot>\``],
          });
        },
      },
    ],
  };
}
