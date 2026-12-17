import { snapshots } from "@kami/core/db";
import { type SectionId, SECTION_IDS } from "@kami/core/settings";
import {
  ChannelType,
  type Guild,
  type GuildChannelCreateOptions,
  type NonThreadGuildBasedChannel,
  OverwriteType,
  PermissionsBitField,
  type Role,
} from "discord.js";
import { and, eq, lt } from "drizzle-orm";
import type { Kami } from "../../framework/kami";

export interface OverwriteSnap {
  id: string;
  type: OverwriteType;
  allow: string;
  deny: string;
}

export interface ChannelSnap {
  name: string;
  type: ChannelType;
  parentId: string | null;
  position: number;
  topic: string | null;
  nsfw: boolean;
  rateLimitPerUser: number;
  bitrate: number | null;
  userLimit: number | null;
  overwrites: OverwriteSnap[];
  tags: { name: string; moderated: boolean; emoji: string | null }[];
}

export interface RoleSnap {
  name: string;
  color: number;
  hoist: boolean;
  permissions: string;
  mentionable: boolean;
  position: number;
  unicodeEmoji: string | null;
  memberIds: string[];
}

const RESTORABLE = new Set<ChannelType>([
  ChannelType.GuildText,
  ChannelType.GuildVoice,
  ChannelType.GuildCategory,
  ChannelType.GuildAnnouncement,
  ChannelType.GuildStageVoice,
  ChannelType.GuildForum,
]);

export function channelSnap(ch: NonThreadGuildBasedChannel): ChannelSnap {
  const any = ch as unknown as Record<string, unknown>;
  return {
    name: ch.name,
    type: ch.type,
    parentId: ch.parentId,
    position: ch.rawPosition,
    topic: typeof any.topic === "string" ? any.topic : null,
    nsfw: !!any.nsfw,
    rateLimitPerUser: typeof any.rateLimitPerUser === "number" ? any.rateLimitPerUser : 0,
    bitrate: typeof any.bitrate === "number" ? any.bitrate : null,
    userLimit: typeof any.userLimit === "number" ? any.userLimit : null,
    overwrites: ch.permissionOverwrites.cache.map((o) => ({ id: o.id, type: o.type, allow: o.allow.bitfield.toString(), deny: o.deny.bitfield.toString() })),
    tags:
      ch.type === ChannelType.GuildForum
        ? ch.availableTags.map((t) => ({ name: t.name, moderated: t.moderated, emoji: t.emoji?.name ?? null }))
        : [],
  };
}

export function roleSnap(role: Role, previous?: RoleSnap): RoleSnap {
  const members = role.members.map((m) => m.id);
  return {
    name: role.name,
    color: role.colors.primaryColor,
    hoist: role.hoist,
    permissions: role.permissions.bitfield.toString(),
    mentionable: role.mentionable,
    position: role.position,
    unicodeEmoji: role.unicodeEmoji,
    memberIds: members.length || !previous ? members : previous.memberIds,
  };
}

function upsert(kami: Kami, guildId: string, type: "channel" | "role", entityId: string, data: ChannelSnap | RoleSnap): void {
  const id = `${type}:${entityId}`;
  const payload = data as unknown as Record<string, unknown>;
  kami.db
    .insert(snapshots)
    .values({ id, guildId, type, entityId, data: payload, updatedAt: Date.now() })
    .onConflictDoUpdate({ target: snapshots.id, set: { data: payload, updatedAt: Date.now() } })
    .run();
}

export function getSnap<T extends ChannelSnap | RoleSnap>(kami: Kami, type: "channel" | "role", entityId: string): T | null {
  const row = kami.db.select().from(snapshots).where(eq(snapshots.id, `${type}:${entityId}`)).get();
  return (row?.data as T | undefined) ?? null;
}

function deleteSnap(kami: Kami, type: "channel" | "role", entityId: string): void {
  kami.db.delete(snapshots).where(eq(snapshots.id, `${type}:${entityId}`)).run();
}

export function snapshotChannel(kami: Kami, ch: NonThreadGuildBasedChannel): void {
  if (RESTORABLE.has(ch.type)) upsert(kami, ch.guild.id, "channel", ch.id, channelSnap(ch));
}

export function snapshotRole(kami: Kami, role: Role): void {
  if (role.id === role.guild.id || role.managed) return;
  upsert(kami, role.guild.id, "role", role.id, roleSnap(role, getSnap<RoleSnap>(kami, "role", role.id) ?? undefined));
}

export function snapshotGuild(kami: Kami, guild: Guild): void {
  kami.db.transaction(() => {
    for (const ch of guild.channels.cache.values()) if (!ch.isThread()) snapshotChannel(kami, ch);
    for (const role of guild.roles.cache.values()) snapshotRole(kami, role);
  });
  const staleBefore = Date.now() - 7 * 86_400_000;
  kami.db.delete(snapshots).where(and(eq(snapshots.guildId, guild.id), lt(snapshots.updatedAt, staleBefore))).run();
}

const pending = new Map<string, NodeJS.Timeout>();

/** Rafraîchit le snapshot d'une entité après un délai, pour que l'anti-raid lise l'état antérieur avant. */
export function debounceSnapshot(key: string, fn: () => void, delayMs = 20_000): void {
  clearTimeout(pending.get(key));
  pending.set(
    key,
    setTimeout(() => {
      pending.delete(key);
      fn();
    }, delayMs),
  );
}

export function overwriteOptions(allow: string, deny: string): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const p of new PermissionsBitField(BigInt(allow)).toArray()) out[p] = true;
  for (const p of new PermissionsBitField(BigInt(deny)).toArray()) out[p] = false;
  return out;
}

function validOverwrites(guild: Guild, list: OverwriteSnap[]) {
  return list
    .filter((o) => (o.type === OverwriteType.Role ? guild.roles.cache.has(o.id) : guild.members.cache.has(o.id)))
    .map((o) => ({ id: o.id, type: o.type, allow: BigInt(o.allow), deny: BigInt(o.deny) }));
}

/** Remplace un ancien ID de salon/rôle par le nouveau dans tous les réglages du serveur. */
export function replaceIdInSettings(kami: Kami, guildId: string, oldId: string, newId: string): void {
  const all = kami.settings.get(guildId);
  for (const id of SECTION_IDS) {
    const raw = JSON.stringify(all[id]);
    if (!raw.includes(oldId)) continue;
    kami.settings.set(guildId, id as SectionId, JSON.parse(raw.split(`"${oldId}"`).join(`"${newId}"`)));
  }
}

export async function restoreChannel(kami: Kami, guild: Guild, oldId: string, reason: string): Promise<string | null> {
  const snap = getSnap<ChannelSnap>(kami, "channel", oldId);
  if (!snap || !RESTORABLE.has(snap.type)) return null;
  const options: GuildChannelCreateOptions = {
    name: snap.name,
    type: snap.type as GuildChannelCreateOptions["type"],
    parent: snap.parentId && guild.channels.cache.has(snap.parentId) ? snap.parentId : null,
    permissionOverwrites: validOverwrites(guild, snap.overwrites),
    reason,
  };
  if (snap.type !== ChannelType.GuildCategory) {
    if (snap.topic && snap.type !== ChannelType.GuildVoice && snap.type !== ChannelType.GuildStageVoice) options.topic = snap.topic;
    options.nsfw = snap.nsfw;
    if (snap.rateLimitPerUser) options.rateLimitPerUser = snap.rateLimitPerUser;
    if (snap.bitrate) options.bitrate = Math.min(snap.bitrate, guild.maximumBitrate);
    if (snap.userLimit) options.userLimit = snap.userLimit;
    if (snap.type === ChannelType.GuildForum && snap.tags.length) {
      options.availableTags = snap.tags.map((t) => ({ name: t.name, moderated: t.moderated, emoji: t.emoji ? { id: null, name: t.emoji } : null }));
    }
  }
  const created = await guild.channels.create(options);
  await created.setPosition(snap.position).catch(() => {});

  if (snap.type === ChannelType.GuildCategory) {
    const children = kami.db.select().from(snapshots).where(and(eq(snapshots.guildId, guild.id), eq(snapshots.type, "channel"))).all();
    for (const row of children) {
      if ((row.data as unknown as ChannelSnap).parentId !== oldId) continue;
      const child = guild.channels.cache.get(row.entityId);
      if (child && !child.isThread() && child.type !== ChannelType.GuildCategory && !child.parentId) {
        await child.setParent(created.id, { lockPermissions: false, reason }).catch(() => {});
      }
    }
  }

  deleteSnap(kami, "channel", oldId);
  snapshotChannel(kami, created);
  replaceIdInSettings(kami, guild.id, oldId, created.id);
  return `Salon **#${created.name}** recréé (<#${created.id}>).`;
}

export async function restoreRole(kami: Kami, guild: Guild, oldId: string, reason: string): Promise<string | null> {
  const snap = getSnap<RoleSnap>(kami, "role", oldId);
  if (!snap) return null;
  const role = await guild.roles.create({
    name: snap.name,
    colors: { primaryColor: snap.color },
    hoist: snap.hoist,
    permissions: BigInt(snap.permissions),
    mentionable: snap.mentionable,
    unicodeEmoji: snap.unicodeEmoji ?? undefined,
    reason,
  });
  await role.setPosition(snap.position).catch(() => {});

  let readded = 0;
  for (const memberId of snap.memberIds) {
    const member = guild.members.cache.get(memberId) ?? (await guild.members.fetch(memberId).catch(() => null));
    if (!member) continue;
    if (await member.roles.add(role, reason).then(() => true).catch(() => false)) readded++;
  }

  for (const row of kami.db.select().from(snapshots).where(and(eq(snapshots.guildId, guild.id), eq(snapshots.type, "channel"))).all()) {
    const ow = (row.data as unknown as ChannelSnap).overwrites.find((o) => o.id === oldId);
    const channel = guild.channels.cache.get(row.entityId);
    if (!ow || !channel || channel.isThread()) continue;
    await channel.permissionOverwrites.create(role, overwriteOptions(ow.allow, ow.deny), { reason }).catch(() => {});
  }

  for (const entry of kami.perms.permRolesOf(guild.id)) {
    if (entry.roleId !== oldId) continue;
    kami.perms.setRolePerm(guild.id, role.id, entry.perm);
    kami.perms.delRolePerm(guild.id, oldId, entry.perm);
  }

  deleteSnap(kami, "role", oldId);
  snapshotRole(kami, role);
  replaceIdInSettings(kami, guild.id, oldId, role.id);
  return `Rôle **${role.name}** recréé et réattribué à ${readded}/${snap.memberIds.length} membre(s).`;
}
