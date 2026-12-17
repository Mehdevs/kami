import { formatDuration, parseDuration, PermLevel } from "@kami/core";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  type GuildBasedChannel,
  type GuildTextBasedChannel,
  type Message,
} from "discord.js";
import { cid } from "../../framework/components";
import type { CommandContext } from "../../framework/context";
import type { Kami } from "../../framework/kami";
import type { Command } from "../../framework/types";
import { replaceIdInSettings } from "../antiraid/snapshots";
import { isLockable, lockAll, lockChannel } from "./lock";

const base = { category: "moderation" as const, slash: { group: "mod" } };
const allChoice = [{ name: "tous", value: "all" }];
const FOURTEEN_DAYS = 14 * 86_400_000;

export type ClearFilter = "bots" | "humains" | "liens" | "fichiers" | "contient";

export function clearPredicate(opts: { userId?: string | null; filter?: ClearFilter | null; text?: string | null }): (m: Message) => boolean {
  const text = opts.text?.toLowerCase() ?? null;
  return (m) => {
    if (opts.userId && m.author.id !== opts.userId) return false;
    switch (opts.filter) {
      case "bots":
        return m.author.bot;
      case "humains":
        return !m.author.bot;
      case "liens":
        return /https?:\/\/|discord\.gg\//i.test(m.content);
      case "fichiers":
        return m.attachments.size > 0;
      case "contient":
        return !!text && m.content.toLowerCase().includes(text);
      default:
        return true;
    }
  };
}

export async function clearMessages(channel: GuildTextBasedChannel, amount: number, predicate: (m: Message) => boolean, before?: string): Promise<number> {
  let remaining = amount;
  let deleted = 0;
  let cursor = before;
  const minTime = Date.now() - FOURTEEN_DAYS + 60_000;
  for (let page = 0; page < 60 && remaining > 0; page++) {
    const batch = await channel.messages.fetch({ limit: 100, before: cursor });
    if (!batch.size) break;
    cursor = batch.last()!.id;
    const eligible = [...batch.values()].filter((m) => m.createdTimestamp > minTime && !m.pinned && predicate(m)).slice(0, remaining);
    if (eligible.length) {
      const res = await channel.bulkDelete(eligible, true);
      deleted += res.size;
      remaining -= eligible.length;
    }
    if (batch.last()!.createdTimestamp < minTime || batch.size < 100) break;
  }
  return deleted;
}

function targetChannel(ctx: CommandContext, name = "salon"): GuildBasedChannel {
  return ctx.channelArg(name) ?? (ctx.channel as unknown as GuildBasedChannel);
}

async function renewChannel(channel: GuildBasedChannel, reason: string, kami: Kami): Promise<GuildBasedChannel | null> {
  if (channel.isThread() || channel.type === ChannelType.GuildCategory) return null;
  const position = channel.rawPosition;
  const clone = await channel.clone({ reason });
  await channel.delete(reason);
  await clone.setPosition(position).catch(() => {});
  replaceIdInSettings(kami, channel.guild.id, channel.id, clone.id);
  return clone;
}

function confirmRow(confirmId: string, cancelId: string, label: string) {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(confirmId).setLabel(label).setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(cancelId).setLabel("Annuler").setStyle(ButtonStyle.Secondary),
  );
}

export function renewConfirm(channelId: string, invokerId: string) {
  return confirmRow(cid("mod", "renew", channelId, invokerId), cid("mod", "cancel", invokerId), "Recréer le salon");
}

export function renewAllConfirm(invokerId: string, step: 1 | 2) {
  return confirmRow(cid("mod", "renewall", invokerId, step), cid("mod", "cancel", invokerId), step === 1 ? "Oui, recréer TOUS les salons" : "Je confirme une seconde fois");
}

export async function renewOne(kami: Kami, channel: GuildBasedChannel, by: string): Promise<GuildBasedChannel | null> {
  return renewChannel(channel, `Renew par ${by}`, kami);
}

export async function renewAll(kami: Kami, guildChannels: GuildBasedChannel[], by: string): Promise<number> {
  let n = 0;
  for (const ch of guildChannels) {
    if (ch.isThread() || ch.type === ChannelType.GuildCategory) continue;
    if (await renewChannel(ch, `Renew all par ${by}`, kami).then(Boolean).catch(() => false)) n++;
  }
  return n;
}

export function channelCommands(): Command[] {
  return [
    {
      ...base,
      name: "lock",
      description: "Verrouille un salon (ou tous : `lock all`)",
      level: PermLevel.Mods,
      options: [
        { name: "salon", description: "Salon (défaut : actuel)", type: "channel" },
        { name: "portee", description: "all = tous les salons", type: "string", choices: allChoice },
      ],
      async run(ctx) {
        if (ctx.string("portee") === "all") {
          if (ctx.level < PermLevel.Owner) return ctx.error("`lock all` nécessite la permission **Owner**.");
          await ctx.defer();
          const n = await lockAll(ctx.guild, true, `Lock all par ${ctx.user.tag}`);
          await ctx.kami.logger.log({ guildId: ctx.guild.id, category: "moderation", event: "lock_all", summary: `${ctx.user.tag} a verrouillé ${n} salon(s)`, actorId: ctx.user.id });
          return ctx.success(`🔒 ${n} salon(s) verrouillé(s).`);
        }
        const ch = targetChannel(ctx);
        if (!isLockable(ch)) return ctx.error("Ce salon ne peut pas être verrouillé.");
        await lockChannel(ch, true, `Lock par ${ctx.user.tag}`);
        await ctx.kami.logger.log({ guildId: ctx.guild.id, category: "moderation", event: "lock", summary: `${ctx.user.tag} a verrouillé <#${ch.id}>`, actorId: ctx.user.id, channelId: ch.id });
        return ctx.success(`🔒 <#${ch.id}> est verrouillé.`);
      },
    },
    {
      ...base,
      name: "unlock",
      description: "Déverrouille un salon (ou tous : `unlock all`)",
      level: PermLevel.Admin,
      options: [
        { name: "salon", description: "Salon (défaut : actuel)", type: "channel" },
        { name: "portee", description: "all = tous les salons", type: "string", choices: allChoice },
      ],
      async run(ctx) {
        if (ctx.string("portee") === "all") {
          if (ctx.level < PermLevel.Owner) return ctx.error("`unlock all` nécessite la permission **Owner**.");
          await ctx.defer();
          const n = await lockAll(ctx.guild, false, `Unlock all par ${ctx.user.tag}`);
          await ctx.kami.logger.log({ guildId: ctx.guild.id, category: "moderation", event: "unlock_all", summary: `${ctx.user.tag} a déverrouillé ${n} salon(s)`, actorId: ctx.user.id });
          return ctx.success(`🔓 ${n} salon(s) déverrouillé(s).`);
        }
        const ch = targetChannel(ctx);
        if (!isLockable(ch)) return ctx.error("Ce salon ne peut pas être déverrouillé.");
        await lockChannel(ch, false, `Unlock par ${ctx.user.tag}`);
        await ctx.kami.logger.log({ guildId: ctx.guild.id, category: "moderation", event: "unlock", summary: `${ctx.user.tag} a déverrouillé <#${ch.id}>`, actorId: ctx.user.id, channelId: ch.id });
        return ctx.success(`🔓 <#${ch.id}> est déverrouillé.`);
      },
    },
    {
      ...base,
      name: "hide",
      description: "Cache un salon à @everyone",
      level: PermLevel.Admin,
      options: [{ name: "salon", description: "Salon (défaut : actuel)", type: "channel" }],
      async run(ctx) {
        const ch = targetChannel(ctx);
        if (ch.isThread()) return ctx.error("Impossible sur un fil.");
        await ch.permissionOverwrites.edit(ctx.guild.roles.everyone, { ViewChannel: false }, { reason: `Hide par ${ctx.user.tag}` });
        return ctx.success(`🙈 <#${ch.id}> est caché.`);
      },
    },
    {
      ...base,
      name: "unhide",
      description: "Rend un salon à nouveau visible pour @everyone",
      level: PermLevel.Admin,
      options: [{ name: "salon", description: "Salon (défaut : actuel)", type: "channel" }],
      async run(ctx) {
        const ch = targetChannel(ctx);
        if (ch.isThread()) return ctx.error("Impossible sur un fil.");
        await ch.permissionOverwrites.edit(ctx.guild.roles.everyone, { ViewChannel: null }, { reason: `Unhide par ${ctx.user.tag}` });
        return ctx.success(`👁️ <#${ch.id}> est de nouveau visible.`);
      },
    },
    {
      ...base,
      name: "slowmode",
      description: "Mode lent d'un salon (ex : 10s, 1m) ou off",
      level: PermLevel.Admin,
      options: [
        { name: "valeur", description: "Durée ou off", type: "string", required: true },
        { name: "salon", description: "Salon (défaut : actuel)", type: "channel" },
      ],
      async run(ctx) {
        const ch = targetChannel(ctx);
        if (!("setRateLimitPerUser" in ch)) return ctx.error("Ce salon n'a pas de mode lent.");
        const raw = ctx.string("valeur")!.toLowerCase();
        const ms = raw === "off" || raw === "0" ? 0 : parseDuration(raw);
        if (ms === null || ms > 21_600_000) return ctx.error("Durée invalide (max 6 h) ou `off`.");
        await ch.setRateLimitPerUser(Math.round(ms / 1000), `Slowmode par ${ctx.user.tag}`);
        return ctx.success(ms ? `🐢 Mode lent de <#${ch.id}> : ${formatDuration(ms)}.` : `Mode lent désactivé sur <#${ch.id}>.`);
      },
    },
    {
      ...base,
      name: "clear",
      aliases: ["purge", "clean"],
      description: "Supprime des messages (filtres : membre, bots, humains, liens, fichiers, contient)",
      level: PermLevel.Admin,
      options: [
        { name: "nombre", description: "Nombre de messages (1-1000, 100 par défaut)", type: "integer", min: 1, max: 1000 },
        { name: "membre", description: "Seulement les messages de ce membre", type: "user" },
        {
          name: "filtre",
          description: "Filtre",
          type: "string",
          choices: ["bots", "humains", "liens", "fichiers", "contient"].map((v) => ({ name: v, value: v })),
        },
        { name: "texte", description: "Texte recherché (filtre contient)", type: "string", rest: true },
      ],
      async run(ctx) {
        const filter = ctx.string("filtre") as ClearFilter | null;
        if (filter === "contient" && !ctx.string("texte")) return ctx.error("Précise le texte : `clear 50 contient mot`.");
        if (ctx.message) await ctx.message.delete().catch(() => {});
        else await ctx.defer(true);
        const n = await clearMessages(ctx.channel, ctx.number("nombre") ?? 100, clearPredicate({ userId: ctx.userArg("membre")?.id, filter, text: ctx.string("texte") }), ctx.message?.id);
        await ctx.kami.logger.log({
          guildId: ctx.guild.id,
          category: "moderation",
          event: "clear",
          summary: `${ctx.user.tag} a supprimé ${n} message(s) dans <#${ctx.channel.id}>`,
          actorId: ctx.user.id,
          channelId: ctx.channel.id,
        });
        if (ctx.interaction) return ctx.success(`🧹 ${n} message(s) supprimé(s).`);
        const msg = await ctx.channel.send({ embeds: [ctx.kami.embeds.success(ctx.guild.id, `🧹 ${n} message(s) supprimé(s).`)] });
        setTimeout(() => void msg.delete().catch(() => {}), 5000);
        return msg;
      },
    },
    {
      ...base,
      name: "renew",
      aliases: ["nuke"],
      description: "Recrée un salon à l'identique (vide ses messages) ; `renew all` pour tous",
      level: PermLevel.Admin,
      options: [
        { name: "salon", description: "Salon (défaut : actuel)", type: "channel" },
        { name: "portee", description: "all = tous les salons", type: "string", choices: allChoice },
      ],
      async run(ctx) {
        if (ctx.string("portee") === "all") {
          if (ctx.level < PermLevel.BotOwner) return ctx.error("`renew all` nécessite d'être **owner du bot**.");
          return ctx.reply({ embeds: [ctx.kami.embeds.warn(ctx.guild.id, "⚠️ Tous les salons vont être **recréés** : tous les messages seront perdus. Confirmer ?")], components: [renewAllConfirm(ctx.user.id, 1)] });
        }
        const ch = targetChannel(ctx);
        if (ch.isThread() || ch.type === ChannelType.GuildCategory) return ctx.error("Impossible sur un fil ou une catégorie.");
        return ctx.reply({ embeds: [ctx.kami.embeds.warn(ctx.guild.id, `<#${ch.id}> va être recréé : tous ses messages seront perdus. Confirmer ?`)], components: [renewConfirm(ch.id, ctx.user.id)] });
      },
    },
  ];
}
