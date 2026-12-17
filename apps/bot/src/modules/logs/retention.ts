import { paths } from "@kami/core";
import { logs, messageCache, voiceSessions } from "@kami/core/db";
import { and, eq, isNotNull, lt } from "drizzle-orm";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { Kami } from "../../framework/kami";

const DAY = 86_400_000;

export function pruneGuild(kami: Kami, guildId: string, now = Date.now()): { logs: number; messages: number; voice: number } {
  const conf = kami.settings.section(guildId, "logs");
  const logCutoff = now - conf.retentionDays * DAY;
  const cacheCutoff = now - conf.messageCacheDays * DAY;

  const removedLogs = kami.db.delete(logs).where(and(eq(logs.guildId, guildId), lt(logs.createdAt, logCutoff))).run().changes;

  const old = kami.db
    .select({ messageId: messageCache.messageId, attachments: messageCache.attachments })
    .from(messageCache)
    .where(and(eq(messageCache.guildId, guildId), lt(messageCache.createdAt, cacheCutoff)))
    .all();
  for (const row of old) {
    if (!row.attachments.some((a) => a.localPath)) continue;
    const dir = join(paths.attachments, guildId, row.messageId);
    if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
  }
  const removedMessages = kami.db.delete(messageCache).where(and(eq(messageCache.guildId, guildId), lt(messageCache.createdAt, cacheCutoff))).run().changes;

  const removedVoice = kami.db
    .delete(voiceSessions)
    .where(and(eq(voiceSessions.guildId, guildId), isNotNull(voiceSessions.leftAt), lt(voiceSessions.joinedAt, logCutoff)))
    .run().changes;

  return { logs: removedLogs, messages: removedMessages, voice: removedVoice };
}

export function runRetention(kami: Kami): void {
  for (const guildId of kami.client.guilds.cache.keys()) {
    const result = pruneGuild(kami, guildId);
    if (result.logs || result.messages || result.voice) kami.log.info({ guildId, ...result }, "Rétention des logs appliquée");
  }
}
