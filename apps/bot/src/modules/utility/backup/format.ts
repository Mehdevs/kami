import { OverwriteType } from "discord.js";
import { z } from "zod";

const snowflake = z.string().regex(/^\d{15,22}$/);
const bitfield = z.string().regex(/^\d+$/);

export const overwriteTargetSchema = z.union([
  z.object({ everyone: z.literal(true) }),
  z.object({ role: z.number().int().min(0) }),
  z.object({ member: snowflake }),
]);

export const backupOverwriteSchema = z.object({ target: overwriteTargetSchema, allow: bitfield, deny: bitfield });

export const backupRoleSchema = z.object({
  name: z.string().min(1).max(100),
  color: z.number().int().min(0).max(0xffffff),
  hoist: z.boolean(),
  mentionable: z.boolean(),
  permissions: bitfield,
  position: z.number().int(),
});

export const backupChannelSchema = z.object({
  name: z.string().min(1).max(100),
  type: z.number().int(),
  parent: z.number().int().min(0).nullable(),
  position: z.number().int(),
  topic: z.string().max(4096).nullable(),
  nsfw: z.boolean(),
  rateLimitPerUser: z.number().int().min(0),
  bitrate: z.number().int().nullable(),
  userLimit: z.number().int().nullable(),
  rtcRegion: z.string().nullable(),
  availableTags: z.array(z.object({ name: z.string().max(20), moderated: z.boolean(), emoji: z.string().nullable() })).default([]),
  overwrites: z.array(backupOverwriteSchema).default([]),
});

export const backupEmojiSchema = z.object({ name: z.string().min(2).max(32), animated: z.boolean(), data: z.string() });

export const backupSchema = z.object({
  version: z.literal(1),
  kind: z.enum(["server", "emoji"]),
  createdAt: z.number().int(),
  source: z.object({ guildId: snowflake, guildName: z.string() }),
  guild: z
    .object({
      name: z.string().min(2).max(100),
      icon: z.string().nullable(),
      banner: z.string().nullable(),
      verificationLevel: z.number().int(),
      explicitContentFilter: z.number().int(),
      defaultMessageNotifications: z.number().int(),
      afkTimeout: z.number().int(),
      afkChannel: z.number().int().min(0).nullable(),
      systemChannel: z.number().int().min(0).nullable(),
      everyonePermissions: bitfield,
    })
    .nullable(),
  roles: z.array(backupRoleSchema).default([]),
  channels: z.array(backupChannelSchema).default([]),
  emojis: z.array(backupEmojiSchema).default([]),
});

export type BackupData = z.infer<typeof backupSchema>;
export type BackupRole = z.infer<typeof backupRoleSchema>;
export type BackupChannel = z.infer<typeof backupChannelSchema>;
export type BackupOverwrite = z.infer<typeof backupOverwriteSchema>;

export interface ResolvedOverwrite {
  id: string;
  type: OverwriteType;
  allow: bigint;
  deny: bigint;
}

export function parseBackup(raw: unknown): BackupData {
  return backupSchema.parse(raw);
}

export function serializeBackup(data: BackupData): string {
  return JSON.stringify(backupSchema.parse(data));
}

/** `roleIds[i]` = ID du rôle recréé pour l'index `i` du backup (null s'il a échoué). */
export function resolveOverwrites(overwrites: BackupOverwrite[], roleIds: (string | null)[], everyoneId: string): ResolvedOverwrite[] {
  const out: ResolvedOverwrite[] = [];
  for (const o of overwrites) {
    const allow = BigInt(o.allow);
    const deny = BigInt(o.deny);
    if ("everyone" in o.target) out.push({ id: everyoneId, type: OverwriteType.Role, allow, deny });
    else if ("role" in o.target) {
      const id = roleIds[o.target.role];
      if (id) out.push({ id, type: OverwriteType.Role, allow, deny });
    } else out.push({ id: o.target.member, type: OverwriteType.Member, allow, deny });
  }
  return out;
}

const CATEGORY = 4;

/** Ordre de création : catégories d'abord, puis les autres salons, chacun trié par position. */
export function channelCreationOrder(channels: BackupChannel[]): number[] {
  const idx = channels.map((_, i) => i);
  const byPos = (a: number, b: number) => channels[a]!.position - channels[b]!.position || a - b;
  return [...idx.filter((i) => channels[i]!.type === CATEGORY).sort(byPos), ...idx.filter((i) => channels[i]!.type !== CATEGORY).sort(byPos)];
}

/** Rôles du plus haut au plus bas : un rôle créé est placé tout en bas, donc créer du haut vers le bas préserve l'ordre. */
export function roleCreationOrder(roles: BackupRole[]): number[] {
  return roles.map((_, i) => i).sort((a, b) => roles[b]!.position - roles[a]!.position || a - b);
}

export function toDataUri(buffer: Buffer, contentType: string): string {
  return `data:${contentType};base64,${buffer.toString("base64")}`;
}

export function backupSummary(data: BackupData): string {
  const parts: string[] = [];
  if (data.kind === "server") parts.push(`${data.roles.length} rôle(s)`, `${data.channels.length} salon(s)`);
  if (data.emojis.length || data.kind === "emoji") parts.push(`${data.emojis.length} emoji(s)`);
  return parts.join(", ");
}

export function generateBackupId(random: () => number = Math.random): string {
  const alphabet = "abcdefghijkmnpqrstuvwxyz23456789";
  let id = "";
  for (let i = 0; i < 10; i++) id += alphabet[Math.floor(random() * alphabet.length)];
  return id;
}
