import { paths } from "@kami/core";
import { serverBackups } from "@kami/core/db";
import {
  ChannelType,
  type Guild,
  type GuildBasedChannel,
  type GuildChannelCreateOptions,
  OverwriteType,
} from "discord.js";
import { and, eq } from "drizzle-orm";
import { mkdirSync } from "node:fs";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Kami } from "../../../framework/kami";
import { errorMessage } from "../../../framework/util";
import {
  type BackupChannel,
  type BackupData,
  type BackupOverwrite,
  backupSummary,
  channelCreationOrder,
  generateBackupId,
  parseBackup,
  resolveOverwrites,
  roleCreationOrder,
  serializeBackup,
  toDataUri,
} from "./format";

const BACKED_UP_TYPES = new Set<ChannelType>([
  ChannelType.GuildText,
  ChannelType.GuildVoice,
  ChannelType.GuildCategory,
  ChannelType.GuildAnnouncement,
  ChannelType.GuildStageVoice,
  ChannelType.GuildForum,
]);

const loading = new Set<string>();

export function isLoading(guildId: string): boolean {
  return loading.has(guildId);
}

async function fetchDataUri(url: string | null): Promise<string | null> {
  if (!url) return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return toDataUri(Buffer.from(await res.arrayBuffer()), res.headers.get("content-type") ?? "image/png");
  } catch {
    return null;
  }
}

function rawPosition(ch: GuildBasedChannel): number {
  return "rawPosition" in ch ? ch.rawPosition : 0;
}

export async function buildBackupData(guild: Guild, kind: "server" | "emoji"): Promise<BackupData> {
  const data: BackupData = {
    version: 1,
    kind,
    createdAt: Date.now(),
    source: { guildId: guild.id, guildName: guild.name },
    guild: null,
    roles: [],
    channels: [],
    emojis: [],
  };

  if (kind === "emoji") {
    await guild.emojis.fetch().catch(() => null);
    for (const e of guild.emojis.cache.values()) {
      const uri = await fetchDataUri(e.imageURL({ extension: e.animated ? "gif" : "png", size: 128 }));
      if (uri && e.name) data.emojis.push({ name: e.name, animated: !!e.animated, data: uri });
    }
    return data;
  }

  await guild.channels.fetch().catch(() => null);
  const roles = guild.roles.cache.filter((r) => r.id !== guild.id && !r.managed).sort((a, b) => b.position - a.position);
  const roleIndex = new Map<string, number>();
  for (const r of roles.values()) {
    roleIndex.set(r.id, data.roles.length);
    data.roles.push({
      name: r.name,
      color: r.colors.primaryColor,
      hoist: r.hoist,
      mentionable: r.mentionable,
      permissions: r.permissions.bitfield.toString(),
      position: r.position,
    });
  }

  const channels = [...guild.channels.cache.values()].filter((c) => BACKED_UP_TYPES.has(c.type));
  const channelIndex = new Map(channels.map((c, i) => [c.id, i]));
  for (const ch of channels) {
    const overwrites: BackupOverwrite[] = [];
    if ("permissionOverwrites" in ch) {
      for (const o of ch.permissionOverwrites.cache.values()) {
        const allow = o.allow.bitfield.toString();
        const deny = o.deny.bitfield.toString();
        if (o.type === OverwriteType.Member) overwrites.push({ target: { member: o.id }, allow, deny });
        else if (o.id === guild.id) overwrites.push({ target: { everyone: true }, allow, deny });
        else if (roleIndex.has(o.id)) overwrites.push({ target: { role: roleIndex.get(o.id)! }, allow, deny });
      }
    }
    const isVoice = ch.type === ChannelType.GuildVoice || ch.type === ChannelType.GuildStageVoice;
    data.channels.push({
      name: ch.name,
      type: ch.type,
      parent: ch.parentId ? (channelIndex.get(ch.parentId) ?? null) : null,
      position: rawPosition(ch),
      topic: "topic" in ch ? (ch.topic ?? null) : null,
      nsfw: "nsfw" in ch ? !!ch.nsfw : false,
      rateLimitPerUser: "rateLimitPerUser" in ch ? (ch.rateLimitPerUser ?? 0) : 0,
      bitrate: isVoice && "bitrate" in ch ? ch.bitrate : null,
      userLimit: isVoice && "userLimit" in ch ? ch.userLimit : null,
      rtcRegion: isVoice && "rtcRegion" in ch ? ch.rtcRegion : null,
      availableTags:
        ch.type === ChannelType.GuildForum
          ? ch.availableTags.map((t) => ({ name: t.name, moderated: t.moderated, emoji: t.emoji && !t.emoji.id ? t.emoji.name : null }))
          : [],
      overwrites,
    });
  }

  data.guild = {
    name: guild.name,
    icon: await fetchDataUri(guild.iconURL({ extension: "png", size: 1024 })),
    banner: await fetchDataUri(guild.bannerURL({ extension: "png", size: 1024 })),
    verificationLevel: guild.verificationLevel,
    explicitContentFilter: guild.explicitContentFilter,
    defaultMessageNotifications: guild.defaultMessageNotifications,
    afkTimeout: guild.afkTimeout,
    afkChannel: guild.afkChannelId ? (channelIndex.get(guild.afkChannelId) ?? null) : null,
    systemChannel: guild.systemChannelId ? (channelIndex.get(guild.systemChannelId) ?? null) : null,
    everyonePermissions: guild.roles.everyone.permissions.bitfield.toString(),
  };
  return data;
}

export interface CreatedBackup {
  id: string;
  name: string;
  sizeBytes: number;
  summary: string;
}

export async function createBackup(kami: Kami, guild: Guild, kind: "server" | "emoji", name: string, createdBy: string): Promise<CreatedBackup> {
  const data = await buildBackupData(guild, kind);
  let id = generateBackupId();
  while (kami.db.select({ id: serverBackups.id }).from(serverBackups).where(eq(serverBackups.id, id)).get()) id = generateBackupId();
  const dir = join(paths.backups, guild.id);
  mkdirSync(dir, { recursive: true });
  const filePath = join(dir, `${id}.json`);
  const json = serializeBackup(data);
  await writeFile(filePath, json, "utf8");
  const sizeBytes = Buffer.byteLength(json);
  kami.db.insert(serverBackups).values({ id, guildId: guild.id, name, kind, filePath, sizeBytes, createdBy }).run();
  const summary = backupSummary(data);
  await kami.logger.log({
    guildId: guild.id,
    category: "server",
    event: "backup_create",
    summary: `Backup ${kind} \`${id}\` (« ${name} ») créée par <@${createdBy}> : ${summary}`,
    actorId: /^\d+$/.test(createdBy) ? createdBy : null,
    data: { id, kind, sizeBytes },
  });
  return { id, name, sizeBytes, summary };
}

export function findBackup(kami: Kami, id: string) {
  return kami.db.select().from(serverBackups).where(eq(serverBackups.id, id.trim().toLowerCase())).get() ?? null;
}

export function listBackups(kami: Kami, guildId: string) {
  return kami.db.select().from(serverBackups).where(eq(serverBackups.guildId, guildId)).all().sort((a, b) => b.createdAt - a.createdAt);
}

export async function readBackup(filePath: string): Promise<BackupData> {
  return parseBackup(JSON.parse(await readFile(filePath, "utf8")));
}

export async function deleteBackup(kami: Kami, guildId: string, id: string): Promise<boolean> {
  const row = kami.db.select().from(serverBackups).where(and(eq(serverBackups.id, id), eq(serverBackups.guildId, guildId))).get();
  if (!row) return false;
  await rm(row.filePath, { force: true });
  kami.db.delete(serverBackups).where(eq(serverBackups.id, id)).run();
  return true;
}

export interface LoadReport {
  roles: number;
  channels: number;
  emojis: number;
  deleted: number;
  failures: string[];
  durationMs: number;
}

export interface LoadOptions {
  deleteExisting: boolean;
  /** Salon conservé même si `deleteExisting` (celui où la restauration a été lancée). */
  keepChannelId?: string | null;
  onProgress?: (text: string) => void;
}

function channelOptions(guild: Guild, ch: BackupChannel, type: ChannelType, parent: string | null, overwrites: ReturnType<typeof resolveOverwrites>): GuildChannelCreateOptions {
  const opts: GuildChannelCreateOptions = { name: ch.name, type: type as GuildChannelCreateOptions["type"], permissionOverwrites: overwrites, reason: "Restauration de backup Fucord" };
  if (type !== ChannelType.GuildCategory) opts.parent = parent;
  if (type === ChannelType.GuildText || type === ChannelType.GuildAnnouncement || type === ChannelType.GuildForum) opts.topic = ch.topic ?? undefined;
  if (type === ChannelType.GuildText || type === ChannelType.GuildForum) opts.rateLimitPerUser = ch.rateLimitPerUser;
  if (type !== ChannelType.GuildCategory) opts.nsfw = ch.nsfw;
  if (type === ChannelType.GuildVoice || type === ChannelType.GuildStageVoice) {
    if (ch.bitrate) opts.bitrate = Math.min(ch.bitrate, guild.maximumBitrate);
    if (ch.userLimit !== null) opts.userLimit = ch.userLimit;
    if (ch.rtcRegion) opts.rtcRegion = ch.rtcRegion;
  }
  if (type === ChannelType.GuildForum && ch.availableTags.length) {
    opts.availableTags = ch.availableTags.slice(0, 20).map((t) => ({ name: t.name, moderated: t.moderated, emoji: t.emoji ? { id: null, name: t.emoji } : null }));
  }
  return opts;
}

const FALLBACK_TYPE: Partial<Record<ChannelType, ChannelType>> = {
  [ChannelType.GuildAnnouncement]: ChannelType.GuildText,
  [ChannelType.GuildStageVoice]: ChannelType.GuildVoice,
  [ChannelType.GuildForum]: ChannelType.GuildText,
};

export async function loadBackup(guild: Guild, data: BackupData, opts: LoadOptions): Promise<LoadReport> {
  if (loading.has(guild.id)) throw new Error("Une restauration est déjà en cours sur ce serveur.");
  loading.add(guild.id);
  const started = Date.now();
  const report: LoadReport = { roles: 0, channels: 0, emojis: 0, deleted: 0, failures: [], durationMs: 0 };
  const fail = (what: string, err: unknown) => report.failures.push(`${what} : ${errorMessage(err)}`.slice(0, 200));
  const progress = (text: string) => opts.onProgress?.(text);
  try {
    const me = guild.members.me;
    if (!me?.permissions.has("Administrator")) throw new Error("La restauration nécessite que le bot soit administrateur.");

    if (opts.deleteExisting && data.kind === "server") {
      progress("Suppression des salons existants…");
      for (const ch of [...guild.channels.cache.values()]) {
        if (ch.id === opts.keepChannelId || ch.isThread()) continue;
        await ch.delete("Restauration de backup Fucord").then(() => report.deleted++).catch((e) => fail(`Suppression du salon #${ch.name}`, e));
      }
      progress("Suppression des rôles existants…");
      for (const role of [...guild.roles.cache.values()]) {
        if (role.id === guild.id || role.managed || !role.editable) continue;
        await role.delete("Restauration de backup Fucord").then(() => report.deleted++).catch((e) => fail(`Suppression du rôle ${role.name}`, e));
      }
    }
    if (opts.deleteExisting && data.emojis.length) {
      progress("Suppression des emojis existants…");
      for (const e of [...guild.emojis.cache.values()]) await e.delete("Restauration de backup Fucord").then(() => report.deleted++).catch((err) => fail(`Suppression de l'emoji ${e.name}`, err));
    }

    if (data.kind === "server" && data.guild) {
      progress("Paramètres du serveur…");
      const g = data.guild;
      await guild
        .edit({
          name: g.name,
          icon: g.icon ?? undefined,
          verificationLevel: g.verificationLevel,
          explicitContentFilter: g.explicitContentFilter,
          defaultMessageNotifications: g.defaultMessageNotifications,
          afkTimeout: g.afkTimeout,
          reason: "Restauration de backup Fucord",
        })
        .catch((e) => fail("Paramètres du serveur", e));
      if (g.banner && guild.features.includes("BANNER")) await guild.setBanner(g.banner).catch((e) => fail("Bannière", e));
      await guild.roles.everyone.setPermissions(BigInt(g.everyonePermissions), "Restauration de backup Fucord").catch((e) => fail("Permissions @everyone", e));

      const roleIds: (string | null)[] = data.roles.map(() => null);
      const order = roleCreationOrder(data.roles);
      for (const [n, i] of order.entries()) {
        const r = data.roles[i]!;
        if (n % 5 === 0) progress(`Rôles : ${n}/${order.length}`);
        try {
          const role = await guild.roles.create({
            name: r.name,
            colors: { primaryColor: r.color },
            hoist: r.hoist,
            mentionable: r.mentionable,
            permissions: BigInt(r.permissions),
            reason: "Restauration de backup Fucord",
          });
          roleIds[i] = role.id;
          report.roles++;
        } catch (e) {
          fail(`Rôle ${r.name}`, e);
        }
      }

      const channelIds: (string | null)[] = data.channels.map(() => null);
      const corder = channelCreationOrder(data.channels);
      for (const [n, i] of corder.entries()) {
        const ch = data.channels[i]!;
        if (n % 5 === 0) progress(`Salons : ${n}/${corder.length}`);
        const parentId = ch.parent !== null ? channelIds[ch.parent] ?? null : null;
        const overwrites = resolveOverwrites(ch.overwrites, roleIds, guild.id);
        try {
          const created = await guild.channels
            .create(channelOptions(guild, ch, ch.type, parentId, overwrites))
            .catch(async (err) => {
              const fallback = FALLBACK_TYPE[ch.type as ChannelType];
              if (fallback === undefined) throw err;
              return guild.channels.create(channelOptions(guild, ch, fallback, parentId, overwrites));
            });
          channelIds[i] = created.id;
          report.channels++;
        } catch (e) {
          fail(`Salon #${ch.name}`, e);
        }
      }

      const afk = g.afkChannel !== null ? channelIds[g.afkChannel] : null;
      const system = g.systemChannel !== null ? channelIds[g.systemChannel] : null;
      if (afk || system) {
        await guild
          .edit({ afkChannel: afk ?? undefined, systemChannel: system ?? undefined, reason: "Restauration de backup Fucord" })
          .catch((e) => fail("Salons AFK / système", e));
      }
    }

    for (const [n, e] of data.emojis.entries()) {
      if (n % 5 === 0) progress(`Emojis : ${n}/${data.emojis.length}`);
      await guild.emojis
        .create({ attachment: e.data, name: e.name, reason: "Restauration de backup Fucord" })
        .then(() => report.emojis++)
        .catch((err) => fail(`Emoji ${e.name}`, err));
    }
    return report;
  } finally {
    report.durationMs = Date.now() - started;
    loading.delete(guild.id);
  }
}

export function firstTextChannel(guild: Guild): GuildBasedChannel | null {
  const me = guild.members.me;
  return (
    guild.systemChannel ??
    guild.channels.cache
      .filter((c) => c.type === ChannelType.GuildText && !!me?.permissionsIn(c).has("SendMessages"))
      .sort((a, b) => rawPosition(a) - rawPosition(b))
      .first() ??
    null
  );
}
