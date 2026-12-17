import {
  type AuditLogChange,
  type Guild,
  type GuildEditOptions,
  type GuildChannelEditOptions,
  type OverwriteResolvable,
  type RoleEditOptions,
} from "discord.js";
import type { Kami } from "../../framework/kami";
import { snapshotChannel, snapshotRole } from "./snapshots";

type Changes = AuditLogChange[] | readonly AuditLogChange[];

function old(changes: Changes, key: string): { found: boolean; value: unknown } {
  const c = changes.find((ch) => ch.key === key);
  return c ? { found: true, value: c.old ?? null } : { found: false, value: undefined };
}

function cdn(kind: "icons" | "banners" | "splashes", guildId: string, hash: unknown): string | null {
  if (typeof hash !== "string" || !hash) return null;
  return `https://cdn.discordapp.com/${kind}/${guildId}/${hash}.${hash.startsWith("a_") ? "gif" : "png"}?size=1024`;
}

const GUILD_KEYS: Record<string, keyof GuildEditOptions> = {
  name: "name",
  description: "description",
  verification_level: "verificationLevel",
  explicit_content_filter: "explicitContentFilter",
  default_message_notifications: "defaultMessageNotifications",
  afk_channel_id: "afkChannel",
  afk_timeout: "afkTimeout",
  system_channel_id: "systemChannel",
  rules_channel_id: "rulesChannel",
  public_updates_channel_id: "publicUpdatesChannel",
  preferred_locale: "preferredLocale",
};

export async function revertGuildUpdate(guild: Guild, changes: Changes, reason: string): Promise<string | null> {
  const edit: GuildEditOptions = { reason };
  const reverted: string[] = [];
  for (const [key, field] of Object.entries(GUILD_KEYS)) {
    const o = old(changes, key);
    if (!o.found) continue;
    (edit as Record<string, unknown>)[field] = o.value;
    reverted.push(key);
  }
  for (const [key, field, kind] of [
    ["icon_hash", "icon", "icons"],
    ["banner_hash", "banner", "banners"],
    ["splash_hash", "splash", "splashes"],
  ] as const) {
    const o = old(changes, key);
    if (!o.found) continue;
    edit[field] = cdn(kind, guild.id, o.value);
    reverted.push(key);
  }
  const skipped = changes.filter((c) => !reverted.includes(c.key)).map((c) => c.key);
  if (reverted.length) await guild.edit(edit);
  if (!reverted.length && !skipped.length) return null;
  return [reverted.length ? `Annulé : ${reverted.join(", ")}` : null, skipped.length ? `Non annulable : ${skipped.join(", ")}` : null].filter(Boolean).join(" — ");
}

const CHANNEL_KEYS: Record<string, keyof GuildChannelEditOptions> = {
  name: "name",
  topic: "topic",
  nsfw: "nsfw",
  rate_limit_per_user: "rateLimitPerUser",
  bitrate: "bitrate",
  user_limit: "userLimit",
  position: "position",
  default_auto_archive_duration: "defaultAutoArchiveDuration",
};

export async function revertChannelUpdate(kami: Kami, guild: Guild, channelId: string, changes: Changes, reason: string): Promise<string | null> {
  const channel = guild.channels.cache.get(channelId);
  if (!channel || channel.isThread()) return null;
  const edit: GuildChannelEditOptions = { reason };
  const keys: string[] = [];
  for (const [key, field] of Object.entries(CHANNEL_KEYS)) {
    const o = old(changes, key);
    if (!o.found) continue;
    (edit as Record<string, unknown>)[field] = o.value;
    keys.push(key);
  }
  if (!keys.length) return null;
  await channel.edit(edit);
  snapshotChannel(kami, channel);
  return `Salon <#${channel.id}> restauré (${keys.join(", ")}).`;
}

/** Annule une création/modification/suppression de permissions sur un salon. */
export async function revertOverwrite(
  kami: Kami,
  guild: Guild,
  channelId: string,
  kind: "create" | "update" | "delete",
  overwriteId: string,
  overwriteType: number,
  changes: Changes,
  reason: string,
): Promise<string | null> {
  const channel = guild.channels.cache.get(channelId);
  if (!channel || channel.isThread()) return null;
  const current: OverwriteResolvable[] = channel.permissionOverwrites.cache
    .filter((o) => o.id !== overwriteId)
    .map((o) => ({ id: o.id, type: o.type, allow: o.allow.bitfield, deny: o.deny.bitfield }));
  if (kind !== "create") {
    const existing = channel.permissionOverwrites.cache.get(overwriteId);
    const allow = old(changes, "allow");
    const deny = old(changes, "deny");
    current.push({
      id: overwriteId,
      type: overwriteType,
      allow: BigInt(String(allow.found ? (allow.value ?? "0") : (existing?.allow.bitfield ?? 0n))),
      deny: BigInt(String(deny.found ? (deny.value ?? "0") : (existing?.deny.bitfield ?? 0n))),
    });
  }
  await channel.permissionOverwrites.set(current, reason);
  snapshotChannel(kami, channel);
  return `Permissions de <#${channel.id}> restaurées pour \`${overwriteId}\`.`;
}

const ROLE_KEYS: Record<string, keyof RoleEditOptions> = {
  name: "name",
  hoist: "hoist",
  mentionable: "mentionable",
  unicode_emoji: "unicodeEmoji",
};

export async function revertRoleUpdate(kami: Kami, guild: Guild, roleId: string, changes: Changes, reason: string): Promise<string | null> {
  const role = guild.roles.cache.get(roleId);
  if (!role || role.managed) return null;
  const edit: RoleEditOptions = { reason };
  const keys: string[] = [];
  for (const [key, field] of Object.entries(ROLE_KEYS)) {
    const o = old(changes, key);
    if (!o.found) continue;
    (edit as Record<string, unknown>)[field] = o.value;
    keys.push(key);
  }
  const perms = old(changes, "permissions");
  if (perms.found) {
    edit.permissions = BigInt(String(perms.value ?? "0"));
    keys.push("permissions");
  }
  const color = old(changes, "color");
  if (color.found) {
    edit.colors = { primaryColor: Number(color.value ?? 0) };
    keys.push("color");
  }
  if (!keys.length) return null;
  await role.edit(edit);
  snapshotRole(kami, role);
  return `Rôle **${role.name}** restauré (${keys.join(", ")}).`;
}
