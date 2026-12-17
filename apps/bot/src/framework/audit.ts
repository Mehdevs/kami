import type { AuditLogEvent, Guild, GuildAuditLogsEntry, User } from "discord.js";

/**
 * Retrouve l'auteur d'une action dans le journal d'audit.
 * À privilégier : l'événement `GuildAuditLogEntryCreate` (temps réel). Ce helper sert de repli
 * pour les événements qui n'ont pas d'entrée d'audit directement exploitable.
 */
export async function findAuditEntry(
  guild: Guild,
  type: AuditLogEvent,
  targetId?: string,
  maxAgeMs = 10_000,
): Promise<GuildAuditLogsEntry | null> {
  const me = guild.members.me;
  if (!me?.permissions.has("ViewAuditLog")) return null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const logs = await guild.fetchAuditLogs({ type, limit: 6 }).catch(() => null);
    const entry = logs?.entries.find((e) => {
      if (Date.now() - e.createdTimestamp > maxAgeMs) return false;
      if (!targetId) return true;
      const target = e.target as { id?: string } | null;
      return target?.id === targetId || e.targetId === targetId;
    });
    if (entry) return entry as GuildAuditLogsEntry;
    await new Promise((r) => setTimeout(r, 1200));
  }
  return null;
}

export async function findExecutor(guild: Guild, type: AuditLogEvent, targetId?: string, maxAgeMs?: number): Promise<User | null> {
  const executor = (await findAuditEntry(guild, type, targetId, maxAgeMs))?.executor;
  if (!executor) return null;
  return executor.partial ? executor.fetch().catch(() => null) : executor;
}
