import { ChannelType, type Guild, type GuildBasedChannel } from "discord.js";

const LOCKABLE = new Set<ChannelType>([ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildForum, ChannelType.GuildVoice, ChannelType.GuildStageVoice]);

export function isLockable(channel: GuildBasedChannel): boolean {
  return LOCKABLE.has(channel.type);
}

export async function lockChannel(channel: GuildBasedChannel, locked: boolean, reason: string): Promise<boolean> {
  if (channel.isThread() || !isLockable(channel)) return false;
  const everyone = channel.guild.roles.everyone;
  const value = locked ? false : null;
  await channel.permissionOverwrites.edit(
    everyone,
    { SendMessages: value, SendMessagesInThreads: value, CreatePublicThreads: value, CreatePrivateThreads: value, AddReactions: value, Speak: value },
    { reason },
  );
  return true;
}

export async function lockAll(guild: Guild, locked: boolean, reason: string): Promise<number> {
  let n = 0;
  for (const channel of guild.channels.cache.values()) {
    if (await lockChannel(channel, locked, reason).catch(() => false)) n++;
  }
  return n;
}
