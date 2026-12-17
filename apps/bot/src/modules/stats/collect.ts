import { messageCache, raidEvents, sanctions, voiceSessions } from "@kami/core/db";
import type { Guild } from "discord.js";
import { and, count, desc, eq, gte, isNull, lt } from "drizzle-orm";
import type { Kami } from "../../framework/kami";
import type { StatsData } from "../../render/stats";

const DAY = 86_400_000;
const WEEKDAYS = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];

/** Les 7 derniers jours calendaires (heure locale), du plus ancien à aujourd'hui. */
export function dayBuckets(now: number): { start: number; end: number; label: string }[] {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const out: { start: number; end: number; label: string }[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    const next = new Date(d);
    next.setDate(d.getDate() + 1);
    out.push({ start: d.getTime(), end: next.getTime(), label: i === 0 ? "auj." : WEEKDAYS[d.getDay()]! });
  }
  return out;
}

export function voiceMinutes(sessions: { joinedAt: number; leftAt: number | null; durationMs: number | null }[], since: number, now: number): number {
  let ms = 0;
  for (const s of sessions) {
    const start = Math.max(s.joinedAt, since);
    const end = s.leftAt ?? now;
    if (end > start) ms += end - start;
  }
  return Math.round(ms / 60_000);
}

export function collectStats(kami: Kami, guild: Guild, now = Date.now()): StatsData {
  const db = kami.db;
  const since7 = now - 7 * DAY;
  const countMessages = (from: number, to = now + 1) =>
    db.select({ n: count() }).from(messageCache).where(and(eq(messageCache.guildId, guild.id), gte(messageCache.createdAt, from), lt(messageCache.createdAt, to))).get()?.n ?? 0;

  const daily = dayBuckets(now).map((b) => ({ label: b.label, count: countMessages(b.start, b.end) }));
  const top = db
    .select({ channelId: messageCache.channelId, n: count() })
    .from(messageCache)
    .where(and(eq(messageCache.guildId, guild.id), gte(messageCache.createdAt, since7)))
    .groupBy(messageCache.channelId)
    .orderBy(desc(count()))
    .limit(3)
    .all();

  const sessions = db
    .select({ joinedAt: voiceSessions.joinedAt, leftAt: voiceSessions.leftAt, durationMs: voiceSessions.durationMs })
    .from(voiceSessions)
    .where(and(eq(voiceSessions.guildId, guild.id), gte(voiceSessions.joinedAt, since7 - DAY)))
    .all();
  const open = db
    .select({ joinedAt: voiceSessions.joinedAt, leftAt: voiceSessions.leftAt, durationMs: voiceSessions.durationMs })
    .from(voiceSessions)
    .where(and(eq(voiceSessions.guildId, guild.id), isNull(voiceSessions.leftAt), lt(voiceSessions.joinedAt, since7 - DAY)))
    .all();

  const members = guild.members.cache;
  const online = members.filter((m) => !m.user.bot && !!m.presence && m.presence.status !== "offline").size;

  return {
    guildName: guild.name,
    members: guild.memberCount,
    online,
    messages24h: countMessages(now - DAY),
    messages7d: countMessages(since7),
    voiceMinutes7d: voiceMinutes([...sessions, ...open], since7, now),
    sanctions7d: db.select({ n: count() }).from(sanctions).where(and(eq(sanctions.guildId, guild.id), gte(sanctions.createdAt, since7))).get()?.n ?? 0,
    raidEvents7d: db.select({ n: count() }).from(raidEvents).where(and(eq(raidEvents.guildId, guild.id), gte(raidEvents.createdAt, since7))).get()?.n ?? 0,
    daily,
    topChannels: top.map((t) => ({ name: guild.channels.cache.get(t.channelId)?.name ?? "salon supprimé", count: t.n })),
    generatedAt: now,
  };
}
