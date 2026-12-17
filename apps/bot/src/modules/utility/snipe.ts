import { PermLevel } from "@kami/core";
import { messageCache } from "@kami/core/db";
import { Events, type Message, type PartialMessage } from "discord.js";
import { and, desc, eq, gte } from "drizzle-orm";
import type { Kami } from "../../framework/kami";
import type { Command } from "../../framework/types";
import { ts } from "../../framework/util";

interface DeletedEntry {
  authorId: string;
  content: string;
  attachments: string[];
  createdAt: number;
  at: number;
}

interface EditedEntry {
  authorId: string;
  before: string;
  after: string;
  url: string;
  at: number;
}

const deleted = new Map<string, DeletedEntry>();
const edited = new Map<string, EditedEntry>();

function ttlMs(kami: Kami, guildId: string): number {
  return kami.settings.section(guildId, "moderation").snipeTtlMinutes * 60_000;
}

export function setupSnipe(kami: Kami): void {
  kami.client.on(Events.MessageDelete, (message: Message | PartialMessage) => {
    if (!message.inGuild() || message.partial || message.author.bot) return;
    if (!message.content && message.attachments.size === 0) return;
    deleted.set(message.channelId, {
      authorId: message.author.id,
      content: message.content,
      attachments: [...message.attachments.values()].map((a) => a.url),
      createdAt: message.createdTimestamp,
      at: Date.now(),
    });
  });

  kami.client.on(Events.MessageUpdate, (oldMessage, newMessage) => {
    if (!newMessage.inGuild() || oldMessage.partial || newMessage.author?.bot) return;
    if (oldMessage.content === newMessage.content || !oldMessage.content) return;
    edited.set(newMessage.channelId, {
      authorId: newMessage.author.id,
      before: oldMessage.content,
      after: newMessage.content ?? "",
      url: newMessage.url,
      at: Date.now(),
    });
  });

  kami.scheduler.every("util-snipe-gc", 10 * 60_000, () => {
    const now = Date.now();
    for (const [k, v] of deleted) if (now - v.at > 24 * 3_600_000) deleted.delete(k);
    for (const [k, v] of edited) if (now - v.at > 24 * 3_600_000) edited.delete(k);
  });
}

function fromDatabase(kami: Kami, channelId: string, since: number): DeletedEntry | null {
  const row = kami.db
    .select()
    .from(messageCache)
    .where(and(eq(messageCache.channelId, channelId), gte(messageCache.deletedAt, since)))
    .orderBy(desc(messageCache.deletedAt))
    .limit(1)
    .get();
  if (!row?.deletedAt) return null;
  return {
    authorId: row.authorId,
    content: row.content,
    attachments: row.attachments.map((a) => a.url),
    createdAt: row.createdAt,
    at: row.deletedAt,
  };
}

function editedFromDatabase(kami: Kami, guildId: string, channelId: string, since: number): EditedEntry | null {
  const row = kami.db
    .select()
    .from(messageCache)
    .where(and(eq(messageCache.channelId, channelId), gte(messageCache.editedAt, since)))
    .orderBy(desc(messageCache.editedAt))
    .limit(1)
    .get();
  if (!row?.editedAt || row.previousContent === null) return null;
  return {
    authorId: row.authorId,
    before: row.previousContent,
    after: row.content,
    url: `https://discord.com/channels/${guildId}/${channelId}/${row.messageId}`,
    at: row.editedAt,
  };
}

export function snipeCommands(): Command[] {
  return [
    {
      name: "snipe",
      description: "Affiche le dernier message supprimé du salon",
      category: "utilitaire",
      level: PermLevel.Public,
      slash: { group: "util" },
      async run(ctx) {
        const conf = ctx.settings.moderation;
        if (!conf.snipeEnabled) return ctx.error("Le snipe est désactivé sur ce serveur.");
        const since = Date.now() - ttlMs(ctx.kami, ctx.guild.id);
        const mem = deleted.get(ctx.channel.id);
        const dbEntry = fromDatabase(ctx.kami, ctx.channel.id, since);
        const entry = [mem, dbEntry].filter((e): e is DeletedEntry => !!e && e.at >= since).sort((a, b) => b.at - a.at)[0];
        if (!entry) return ctx.info("Aucun message supprimé récemment dans ce salon.");
        const author = await ctx.kami.client.users.fetch(entry.authorId).catch(() => null);
        const images = entry.attachments.filter((u) => /\.(png|jpe?g|gif|webp)(\?|$)/i.test(u));
        const others = entry.attachments.filter((u) => !images.includes(u));
        return ctx.cards({
          accent: "warn",
          icon: "trash",
          eyebrow: "Snipe · message supprimé",
          title: author?.displayName ?? author?.username ?? entry.authorId,
          description: `<@${entry.authorId}> · envoyé ${ts(entry.createdAt, "R")} · supprimé ${ts(entry.at, "R")}`,
          thumbnail: author?.displayAvatarURL({ size: 256 }),
          body: [`>>> ${entry.content.slice(0, 3000) || "*Aucun texte*"}`, ...(others.length ? [`-# PIÈCES JOINTES\n${others.map((u, i) => `[Fichier ${i + 1}](${u})`).join("  ·  ")}`] : [])],
          images: images.length ? images : undefined,
        });
      },
    },
    {
      name: "editsnipe",
      aliases: ["esnipe"],
      description: "Affiche le dernier message modifié du salon (avant / après)",
      category: "utilitaire",
      level: PermLevel.Public,
      slash: { group: "util" },
      async run(ctx) {
        const conf = ctx.settings.moderation;
        if (!conf.snipeEnabled) return ctx.error("Le snipe est désactivé sur ce serveur.");
        const since = Date.now() - ttlMs(ctx.kami, ctx.guild.id);
        const entry = [edited.get(ctx.channel.id), editedFromDatabase(ctx.kami, ctx.guild.id, ctx.channel.id, since)]
          .filter((e): e is EditedEntry => !!e && e.at >= since)
          .sort((a, b) => b.at - a.at)[0];
        if (!entry) return ctx.info("Aucun message modifié récemment dans ce salon.");
        const author = await ctx.kami.client.users.fetch(entry.authorId).catch(() => null);
        return ctx.cards({
          accent: "info",
          icon: "edit",
          eyebrow: "Snipe · message modifié",
          title: author?.displayName ?? author?.username ?? entry.authorId,
          description: `<@${entry.authorId}> · modifié ${ts(entry.at, "R")} · [aller au message](${entry.url})`,
          thumbnail: author?.displayAvatarURL({ size: 256 }),
          body: [`-# AVANT\n>>> ${entry.before.slice(0, 1700) || "*Vide*"}`, `-# APRÈS\n>>> ${entry.after.slice(0, 1700) || "*Vide*"}`],
        });
      },
    },
  ];
}
