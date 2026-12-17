import { paths } from "@kami/core";
import { type CachedAttachment, messageCache } from "@kami/core/db";
import {
  type Attachment,
  AttachmentBuilder,
  AuditLogEvent,
  type Collection,
  Events,
  type Message,
  type OmitPartialGroupDMChannel,
  type PartialMessage,
  type ReadonlyCollection,
  type Snowflake,
} from "discord.js";
import { eq, inArray } from "drizzle-orm";
import { createWriteStream, existsSync, mkdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import type { Kami } from "../../framework/kami";
import { ts } from "../../framework/util";
import { clip, sanitizeFileName } from "./diff";
import { emit, isLogChannel, logEmbed, type LogsState, textFile, who } from "./shared";

type AnyMessage = Message | PartialMessage | OmitPartialGroupDMChannel<Message | PartialMessage>;

const UPLOAD_LIMIT = 10 * 1024 * 1024;

function parentOf(message: AnyMessage): string | null {
  const ch = message.channel;
  return ch && "parentId" in ch ? (ch.parentId ?? null) : null;
}

function cachable(kami: Kami, message: Message<true>): boolean {
  if (message.author.id === kami.client.user?.id) return false;
  const conf = kami.settings.section(message.guildId, "logs");
  if (message.author.bot && conf.ignoreBots) return false;
  if (conf.ignoredChannels.includes(message.channelId)) return false;
  const parent = parentOf(message);
  if (parent && conf.ignoredChannels.includes(parent)) return false;
  return !isLogChannel(kami, message.guildId, message.channelId);
}

function toCached(a: Attachment): CachedAttachment {
  return { id: a.id, name: a.name, url: a.url, size: a.size, contentType: a.contentType, localPath: null };
}

async function archive(kami: Kami, message: Message<true>, items: CachedAttachment[]): Promise<void> {
  const conf = kami.settings.section(message.guildId, "logs");
  if (!conf.archiveAttachments || items.length === 0) return;
  const max = conf.maxAttachmentMb * 1024 * 1024;
  const dir = join(paths.attachments, message.guildId, message.id);
  let changed = false;
  for (const item of items) {
    if (item.size > max) continue;
    try {
      mkdirSync(dir, { recursive: true });
      const target = join(dir, `${item.id}-${sanitizeFileName(item.name)}`);
      const res = await fetch(item.url);
      if (!res.ok || !res.body) continue;
      await pipeline(Readable.fromWeb(res.body as unknown as WebReadableStream), createWriteStream(target));
      item.localPath = target;
      changed = true;
    } catch (err) {
      kami.log.debug({ err, messageId: message.id }, "Archivage de pièce jointe impossible");
    }
  }
  if (changed) kami.db.update(messageCache).set({ attachments: items }).where(eq(messageCache.messageId, message.id)).run();
}

function onCreate(kami: Kami, message: Message): void {
  if (!message.inGuild() || message.system || !cachable(kami, message)) return;
  const attachments = [...message.attachments.values()].map(toCached);
  kami.db
    .insert(messageCache)
    .values({
      messageId: message.id,
      guildId: message.guildId,
      channelId: message.channelId,
      authorId: message.author.id,
      content: message.content,
      attachments,
      embedsCount: message.embeds.length,
      createdAt: message.createdTimestamp,
    })
    .onConflictDoNothing()
    .run();
  if (attachments.length) void archive(kami, message, attachments);
}

function cachedRow(kami: Kami, id: string) {
  return kami.db.select().from(messageCache).where(eq(messageCache.messageId, id)).get();
}

async function onUpdate(kami: Kami, oldMessage: AnyMessage, newMessage: AnyMessage): Promise<void> {
  if (!newMessage.guildId) return;
  const fresh = newMessage.partial ? await newMessage.fetch().catch(() => null) : newMessage;
  if (!fresh || !fresh.inGuild() || fresh.system) return;
  const row = cachedRow(kami, fresh.id);
  const before = oldMessage.partial || oldMessage.content === null ? (row?.content ?? null) : oldMessage.content;
  const after = fresh.content;
  if (before === after) return;
  if (row) kami.db.update(messageCache).set({ content: after, previousContent: before, editedAt: Date.now() }).where(eq(messageCache.messageId, fresh.id)).run();
  else if (cachable(kami, fresh)) onCreate(kami, fresh);
  if (fresh.author.id === kami.client.user?.id || isLogChannel(kami, fresh.guildId, fresh.channelId)) return;

  const known = before !== null;
  const tooLong = (before?.length ?? 0) > 1024 || after.length > 1024;
  const files = tooLong ? [textFile(`edition-${fresh.id}.txt`, `AVANT :\n${before ?? "(inconnu)"}\n\nAPRÈS :\n${after}`)] : undefined;
  const embed = logEmbed("messages", {
    title: "✏️ Message modifié",
    author: fresh.author,
    url: fresh.url,
    description: `${who(fresh.author)} dans <#${fresh.channelId}> — [aller au message](${fresh.url})`,
    fields: [
      { name: "Avant", value: known ? clip(before || "*vide*") : "*inconnu (message non mis en cache)*" },
      { name: "Après", value: clip(after || "*vide*") },
    ],
    ids: { Auteur: fresh.author.id, Message: fresh.id, Salon: fresh.channelId },
  });
  await emit(
    kami,
    {
      guildId: fresh.guildId,
      category: "messages",
      event: "message_edit",
      summary: `${fresh.author.tag} a modifié un message dans <#${fresh.channelId}>`,
      actorId: fresh.author.id,
      targetId: fresh.id,
      channelId: fresh.channelId,
      data: { before, after, url: fresh.url },
      embed,
      files,
    },
    { channelId: fresh.channelId, parentId: parentOf(fresh), isBot: fresh.author.bot },
  );
}

function localFiles(attachments: CachedAttachment[]): { files: AttachmentBuilder[]; skipped: CachedAttachment[] } {
  const files: AttachmentBuilder[] = [];
  const skipped: CachedAttachment[] = [];
  let total = 0;
  for (const a of attachments) {
    const ok = a.localPath && existsSync(a.localPath) && total + statSync(a.localPath).size <= UPLOAD_LIMIT;
    if (ok) {
      total += statSync(a.localPath!).size;
      files.push(new AttachmentBuilder(a.localPath!, { name: sanitizeFileName(a.name) }));
    } else skipped.push(a);
  }
  return { files, skipped };
}

async function onDelete(kami: Kami, state: LogsState, message: AnyMessage): Promise<void> {
  if (!message.guildId || !message.guild) return;
  const guild = message.guild;
  const row = cachedRow(kami, message.id);
  if (row) kami.db.update(messageCache).set({ deletedAt: Date.now() }).where(eq(messageCache.messageId, message.id)).run();
  const authorId = row?.authorId ?? message.author?.id ?? null;
  if (authorId === kami.client.user?.id || isLogChannel(kami, guild.id, message.channelId)) return;
  if (!row && message.author?.bot && kami.settings.section(guild.id, "logs").ignoreBots) return;

  const author = message.author ?? (authorId ? await kami.client.users.fetch(authorId).catch(() => null) : null);
  if (author?.bot && kami.settings.section(guild.id, "logs").ignoreBots) return;
  const content = row?.content ?? (message.partial ? null : message.content);
  const attachments: CachedAttachment[] = row?.attachments ?? [...(message.attachments?.values() ?? [])].map(toCached);
  const executor = authorId
    ? await state.aggregated.detect(guild, AuditLogEvent.MessageDelete, (e, extra) => e.targetId === authorId && extra.channel?.id === message.channelId)
    : null;

  const { files, skipped } = localFiles(attachments);
  const tooLong = (content?.length ?? 0) > 1024;
  if (tooLong) files.push(textFile(`message-${message.id}.txt`, content!));
  const createdAt = row?.createdAt ?? message.createdTimestamp;
  const fields = [
    { name: "Contenu", value: content === null ? "*inconnu (message non mis en cache)*" : clip(content || "*vide*") },
    { name: "Auteur", value: who(author, authorId), inline: true },
    { name: "Salon", value: `<#${message.channelId}>`, inline: true },
    { name: "Supprimé par", value: executor ? who(executor) : "l'auteur (ou inconnu)", inline: true },
    { name: "Envoyé", value: createdAt ? ts(createdAt) : "*inconnu*", inline: true },
  ];
  if (attachments.length) {
    fields.push({
      name: `Pièces jointes (${attachments.length})`,
      value: clip(attachments.map((a) => `${a.localPath ? "💾" : "🔗"} ${a.name}${skipped.includes(a) && a.localPath ? " (trop lourd pour être ré-uploadé)" : ""}`).join("\n")),
    });
  }
  const embed = logEmbed("messages", {
    title: "🗑️ Message supprimé",
    author,
    fields,
    color: 0xef4444,
    ids: { Auteur: authorId, Message: message.id, Salon: message.channelId },
  });
  await emit(
    kami,
    {
      guildId: guild.id,
      category: "messages",
      event: "message_delete",
      summary: `Message de ${author?.tag ?? authorId ?? "inconnu"} supprimé dans <#${message.channelId}>${executor ? ` par ${executor.tag}` : ""}`,
      actorId: executor?.id ?? authorId,
      targetId: message.id,
      channelId: message.channelId,
      data: { authorId, content, attachments: attachments.map((a) => ({ name: a.name, url: a.url, localPath: a.localPath })), executorId: executor?.id ?? null },
      embed,
      files,
    },
    { channelId: message.channelId, parentId: parentOf(message), isBot: author?.bot },
  );
}

async function onBulkDelete(
  kami: Kami,
  state: LogsState,
  messages: ReadonlyCollection<Snowflake, AnyMessage> | Collection<Snowflake, AnyMessage>,
  channelId: string,
  guildId: string,
): Promise<void> {
  const ids = [...messages.keys()];
  if (ids.length === 0) return;
  const rows = kami.db.select().from(messageCache).where(inArray(messageCache.messageId, ids)).all();
  kami.db.update(messageCache).set({ deletedAt: Date.now() }).where(inArray(messageCache.messageId, ids)).run();
  const byId = new Map(rows.map((r) => [r.messageId, r]));
  const export_ = [...messages.values()]
    .map((m) => {
      const r = byId.get(m.id);
      const authorId = r?.authorId ?? m.author?.id ?? null;
      return {
        id: m.id,
        authorId,
        authorName: m.author?.tag ?? null,
        content: r?.content ?? (m.partial ? null : m.content) ?? null,
        attachments: (r?.attachments ?? []).map((a) => ({ name: a.name, url: a.url, archived: !!a.localPath })),
        createdAt: new Date(r?.createdAt ?? m.createdTimestamp).toISOString(),
      };
    })
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const entry = await state.audit.wait(guildId, [AuditLogEvent.MessageBulkDelete], (e) => e.targetId === channelId);
  const executor = entry?.executorId ? await kami.client.users.fetch(entry.executorId).catch(() => null) : null;
  const known = export_.filter((m) => m.content !== null).length;
  const embed = logEmbed("messages", {
    title: "🧹 Suppression de messages en masse",
    description: `**${ids.length}** messages supprimés dans <#${channelId}>${executor ? ` par ${who(executor)}` : ""}.\n${known} contenu(s) retrouvé(s) dans le cache — export complet joint.`,
    color: 0xef4444,
    ids: { Salon: channelId, Exécuteur: executor?.id },
  });
  await emit(
    kami,
    {
      guildId,
      category: "messages",
      event: "message_bulk_delete",
      summary: `${ids.length} messages supprimés en masse dans <#${channelId}>${executor ? ` par ${executor.tag}` : ""}`,
      actorId: executor?.id ?? null,
      channelId,
      data: { count: ids.length, messages: export_ },
      embed,
      files: [textFile(`bulk_messages-${channelId}-${Date.now()}.json`, JSON.stringify({ channelId, executorId: executor?.id ?? null, messages: export_ }, null, 2))],
    },
    { channelId },
  );
}

export function setupMessageLogs(kami: Kami, state: LogsState): void {
  kami.client.on(Events.MessageCreate, (m) => {
    try {
      onCreate(kami, m);
    } catch (err) {
      kami.log.warn({ err }, "Mise en cache du message impossible");
    }
  });
  kami.client.on(Events.MessageUpdate, (o, n) => void onUpdate(kami, o, n).catch((err) => kami.log.warn({ err }, "Log d'édition impossible")));
  kami.client.on(Events.MessageDelete, (m) => void onDelete(kami, state, m).catch((err) => kami.log.warn({ err }, "Log de suppression impossible")));
  kami.client.on(Events.MessageBulkDelete, (messages, channel) =>
    void onBulkDelete(kami, state, messages, channel.id, channel.guildId).catch((err) => kami.log.warn({ err }, "Log de suppression en masse impossible")),
  );
}
