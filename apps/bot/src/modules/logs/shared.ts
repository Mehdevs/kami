import { LOG_CATEGORY_LABELS, type LogCategory } from "@kami/core";
import {
  type APIEmbedField,
  AttachmentBuilder,
  AuditLogEvent,
  EmbedBuilder,
  type Guild,
  type GuildAuditLogsEntry,
  type User,
} from "discord.js";
import { EventEmitter } from "node:events";
import type { GuildLogInput } from "../../framework/guildlog";
import type { Kami } from "../../framework/kami";
import { clip } from "./diff";

export const CATEGORY_COLORS: Record<LogCategory, number> = {
  messages: 0x3b82f6,
  members: 0x22c55e,
  moderation: 0xef4444,
  voice: 0x8b5cf6,
  server: 0xf59e0b,
  roles: 0xec4899,
  invites: 0x14b8a6,
  boosts: 0xf472b6,
  bot: 0x64748b,
  raid: 0xdc2626,
  dashboard: 0x0ea5e9,
};

export interface LogEmbedOptions {
  title: string;
  description?: string;
  author?: User | null;
  fields?: APIEmbedField[];
  ids?: Record<string, string | null | undefined>;
  url?: string;
  thumbnail?: string | null;
  color?: number;
}

const QUOTED_FIELDS = new Set(["Avant", "Après", "Contenu", "Message"]);

function stripLeadingEmoji(name: string): string {
  return name.replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\s]+/u, "") || name;
}

/** Le contenu d'un message est cité tel quel ; les placeholders en italique ne le sont pas. */
function quoteContent(value: string): string {
  if (/^\*[^*].*\*$/s.test(value)) return value;
  return value.split("\n").map((l) => `> ${l}`).join("\n");
}

export function logEmbed(category: LogCategory, o: LogEmbedOptions): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setColor(o.color ?? CATEGORY_COLORS[category])
    .setTitle(clip(o.title, 256))
    .setTimestamp();
  if (o.description) embed.setDescription(clip(o.description, 4096));
  if (o.author) embed.setAuthor({ name: o.author.tag, iconURL: o.author.displayAvatarURL({ size: 64 }) });
  else embed.setAuthor({ name: `Logs · ${LOG_CATEGORY_LABELS[category]}` });
  if (o.url) embed.setURL(o.url);
  if (o.thumbnail) embed.setThumbnail(o.thumbnail);
  const fields = (o.fields ?? [])
    .filter((f) => f.value)
    .slice(0, 25)
    .map((f) => {
      const name = stripLeadingEmoji(f.name);
      return { ...f, name: clip(name, 256), value: clip(QUOTED_FIELDS.has(name) ? quoteContent(f.value) : f.value, 1024) };
    });
  if (fields.length) embed.addFields(fields);
  const ids = Object.entries(o.ids ?? {}).filter(([, v]) => v).map(([k, v]) => `${k} : ${v}`);
  embed.setFooter({ text: clip(ids.length ? ids.join(" • ") : LOG_CATEGORY_LABELS[category], 2048) });
  return embed;
}

export function textFile(name: string, content: string): AttachmentBuilder {
  return new AttachmentBuilder(Buffer.from(content, "utf8"), { name });
}

export interface LogContext {
  channelId?: string | null;
  parentId?: string | null;
  isBot?: boolean;
}

export function shouldLog(kami: Kami, guildId: string, ctx: LogContext = {}): boolean {
  const conf = kami.settings.section(guildId, "logs");
  if (!conf.enabled) return false;
  if (ctx.isBot && conf.ignoreBots) return false;
  if (ctx.channelId && conf.ignoredChannels.includes(ctx.channelId)) return false;
  if (ctx.parentId && conf.ignoredChannels.includes(ctx.parentId)) return false;
  return true;
}

export function isLogChannel(kami: Kami, guildId: string, channelId: string): boolean {
  const channels = kami.settings.section(guildId, "logs").channels;
  return Object.values(channels).includes(channelId);
}

export async function emit(kami: Kami, input: GuildLogInput, ctx: LogContext = {}): Promise<void> {
  if (!shouldLog(kami, input.guildId, ctx)) return;
  await kami.logger.log(input);
}

export function who(user: User | null | undefined, fallbackId?: string | null): string {
  if (user) return `${user} (\`${user.tag}\`)`;
  if (fallbackId) return `<@${fallbackId}>`;
  return "*inconnu*";
}

interface BufferedEntry {
  entry: GuildAuditLogsEntry;
  at: number;
}

const BUFFER_TTL = 15_000;

/** Entrées d'audit récentes reçues en temps réel, pour retrouver l'auteur d'un événement gateway sans requête API. */
export class AuditBuffer {
  private entries = new Map<string, BufferedEntry[]>();
  private emitter = new EventEmitter();

  constructor() {
    this.emitter.setMaxListeners(200);
  }

  push(guild: Guild, entry: GuildAuditLogsEntry): void {
    const now = Date.now();
    const list = (this.entries.get(guild.id) ?? []).filter((e) => now - e.at < BUFFER_TTL);
    list.push({ entry, at: now });
    this.entries.set(guild.id, list);
    this.emitter.emit(guild.id, entry);
  }

  find(guildId: string, types: AuditLogEvent[], predicate: (e: GuildAuditLogsEntry) => boolean = () => true): GuildAuditLogsEntry | null {
    const now = Date.now();
    const list = this.entries.get(guildId) ?? [];
    for (let i = list.length - 1; i >= 0; i--) {
      const { entry, at } = list[i]!;
      if (now - at < BUFFER_TTL && types.includes(entry.action) && predicate(entry)) return entry;
    }
    return null;
  }

  wait(guildId: string, types: AuditLogEvent[], predicate: (e: GuildAuditLogsEntry) => boolean = () => true, timeoutMs = 2500): Promise<GuildAuditLogsEntry | null> {
    const found = this.find(guildId, types, predicate);
    if (found) return Promise.resolve(found);
    return new Promise((resolve) => {
      const onEntry = (entry: GuildAuditLogsEntry) => {
        if (!types.includes(entry.action) || !predicate(entry)) return;
        clearTimeout(timer);
        this.emitter.off(guildId, onEntry);
        resolve(entry);
      };
      const timer = setTimeout(() => {
        this.emitter.off(guildId, onEntry);
        resolve(null);
      }, timeoutMs);
      this.emitter.on(guildId, onEntry);
    });
  }
}

type AggregatedType = AuditLogEvent.MessageDelete | AuditLogEvent.MemberDisconnect | AuditLogEvent.MemberMove;

interface AggregatedExtra {
  count?: number;
  channel?: { id: string };
}

/**
 * Discord agrège certaines entrées d'audit (suppression de message, déconnexion/déplacement vocal) :
 * l'entrée existante voit son compteur augmenter sans événement temps réel. On compare donc les compteurs.
 */
export class AggregatedAuditTracker {
  private seen = new Map<string, number>();

  private canRead(guild: Guild): boolean {
    return !!guild.members.me?.permissions.has("ViewAuditLog");
  }

  async prime(guild: Guild, types: AggregatedType[]): Promise<void> {
    if (!this.canRead(guild)) return;
    for (const type of types) {
      const logs = await guild.fetchAuditLogs({ type, limit: 10 }).catch(() => null);
      for (const e of logs?.entries.values() ?? []) this.seen.set(e.id, (e.extra as AggregatedExtra | null)?.count ?? 1);
    }
  }

  async detect(guild: Guild, type: AggregatedType, predicate: (e: GuildAuditLogsEntry, extra: AggregatedExtra) => boolean): Promise<User | null> {
    if (!this.canRead(guild)) return null;
    const logs = await guild.fetchAuditLogs({ type, limit: 5 }).catch(() => null);
    if (!logs) return null;
    let found: GuildAuditLogsEntry | null = null;
    for (const raw of logs.entries.values()) {
      const e = raw as GuildAuditLogsEntry;
      const extra = (e.extra as AggregatedExtra | null) ?? {};
      const count = extra.count ?? 1;
      const prev = this.seen.get(e.id);
      this.seen.set(e.id, count);
      if (found) continue;
      const fresh = prev === undefined ? Date.now() - e.createdTimestamp < 10_000 : count > prev;
      if (fresh && predicate(e, extra)) found = e;
    }
    if (this.seen.size > 5000) this.seen = new Map([...this.seen].slice(-1000));
    const executor = found?.executor;
    if (!executor) return null;
    return executor.partial ? executor.fetch().catch(() => null) : executor;
  }
}

export interface LogsState {
  audit: AuditBuffer;
  aggregated: AggregatedAuditTracker;
  startedAt: number;
}

export async function executorOf(kami: Kami, entry: GuildAuditLogsEntry | null): Promise<User | null> {
  if (!entry?.executorId) return null;
  if (entry.executor && !entry.executor.partial) return entry.executor;
  return kami.client.users.fetch(entry.executorId).catch(() => null);
}

export function isSelf(kami: Kami, userId: string | null | undefined): boolean {
  return !!userId && userId === kami.client.user?.id;
}
