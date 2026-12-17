import {
  ChannelType,
  type Guild,
  type GuildBasedChannel,
  type GuildMember,
  type MessageCreateOptions,
  PermissionFlagsBits,
  type PermissionsBitField,
  type Role,
  type User,
} from "discord.js";

export const DANGEROUS_PERMISSIONS =
  PermissionFlagsBits.Administrator |
  PermissionFlagsBits.BanMembers |
  PermissionFlagsBits.KickMembers |
  PermissionFlagsBits.ManageGuild |
  PermissionFlagsBits.ManageRoles |
  PermissionFlagsBits.ManageChannels |
  PermissionFlagsBits.ManageWebhooks |
  PermissionFlagsBits.ModerateMembers |
  PermissionFlagsBits.MentionEveryone |
  PermissionFlagsBits.ManageGuildExpressions |
  PermissionFlagsBits.ManageMessages |
  PermissionFlagsBits.ManageNicknames;

export function hasDangerous(perms: Readonly<PermissionsBitField> | bigint): boolean {
  const bits = typeof perms === "bigint" ? perms : perms.bitfield;
  return (bits & DANGEROUS_PERMISSIONS) !== 0n;
}

export function idFrom(raw: string): string | null {
  const m = raw.match(/^(?:<[@#][!&]?)?(\d{15,22})>?$/);
  return m ? m[1]! : null;
}

export async function resolveUser(guild: Guild, raw: string): Promise<User | null> {
  const id = idFrom(raw);
  if (id) return guild.client.users.fetch(id).catch(() => null);
  const member = await resolveMember(guild, raw);
  return member?.user ?? null;
}

export async function resolveMember(guild: Guild, raw: string): Promise<GuildMember | null> {
  const id = idFrom(raw);
  if (id) return guild.members.fetch(id).catch(() => null);
  const query = raw.toLowerCase();
  const cached = guild.members.cache.find(
    (m) => m.user.username.toLowerCase() === query || m.displayName.toLowerCase() === query || m.user.tag.toLowerCase() === query,
  );
  if (cached) return cached;
  const found = await guild.members.fetch({ query: raw, limit: 1 }).catch(() => null);
  return found?.first() ?? null;
}

export function resolveRole(guild: Guild, raw: string): Role | null {
  const id = idFrom(raw);
  if (id) return guild.roles.cache.get(id) ?? null;
  const query = raw.toLowerCase().replace(/^@/, "");
  return guild.roles.cache.find((r) => r.name.toLowerCase() === query) ?? null;
}

export function resolveChannel(guild: Guild, raw: string): GuildBasedChannel | null {
  const id = idFrom(raw);
  if (id) return guild.channels.cache.get(id) ?? null;
  const query = raw.toLowerCase().replace(/^#/, "");
  return guild.channels.cache.find((c) => c.name.toLowerCase() === query) ?? null;
}

export function splitArgs(input: string): { value: string; start: number }[] {
  const out: { value: string; start: number }[] = [];
  const re = /"([^"]*)"|(\S+)/g;
  for (const m of input.matchAll(re)) out.push({ value: m[1] ?? m[2]!, start: m.index! });
  return out;
}

export function ts(ms: number, style: "f" | "F" | "R" | "d" | "D" | "t" | "T" = "f"): string {
  return `<t:${Math.floor(ms / 1000)}:${style}>`;
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export function chunkText(lines: string[], max = 4000): string[] {
  const pages: string[] = [];
  let current = "";
  for (const line of lines) {
    if ((current + "\n" + line).length > max) {
      if (current) pages.push(current);
      current = line.slice(0, max);
    } else current = current ? `${current}\n${line}` : line;
  }
  if (current) pages.push(current);
  return pages;
}

export async function safeDm(user: User, options: string | MessageCreateOptions): Promise<boolean> {
  try {
    await user.send(options);
    return true;
  } catch {
    return false;
  }
}

/** Retire tous les rôles retirables d'un membre (au-dessous du rôle le plus haut du bot, non gérés). */
export async function derank(member: GuildMember, reason: string): Promise<number> {
  const me = member.guild.members.me;
  if (!me) return 0;
  const removable = member.roles.cache.filter(
    (r) => r.id !== member.guild.id && !r.managed && r.comparePositionTo(me.roles.highest) < 0,
  );
  if (removable.size === 0) return 0;
  await member.roles.remove(removable, reason);
  return removable.size;
}

export function canManageMember(target: GuildMember): boolean {
  const me = target.guild.members.me;
  if (!me) return false;
  if (target.id === target.guild.ownerId) return false;
  return target.roles.highest.comparePositionTo(me.roles.highest) < 0;
}

export function channelKind(type: ChannelType): "text" | "voice" | "category" | "forum" | "announcement" | "stage" | "thread" | "other" {
  switch (type) {
    case ChannelType.GuildText:
      return "text";
    case ChannelType.GuildVoice:
      return "voice";
    case ChannelType.GuildCategory:
      return "category";
    case ChannelType.GuildForum:
    case ChannelType.GuildMedia:
      return "forum";
    case ChannelType.GuildAnnouncement:
      return "announcement";
    case ChannelType.GuildStageVoice:
      return "stage";
    case ChannelType.PublicThread:
    case ChannelType.PrivateThread:
    case ChannelType.AnnouncementThread:
      return "thread";
    default:
      return "other";
  }
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}
