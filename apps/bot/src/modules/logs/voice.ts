import { formatDuration } from "@kami/core";
import { voiceSessions } from "@kami/core/db";
import { AuditLogEvent, Events, type VoiceState } from "discord.js";
import { and, eq, isNull } from "drizzle-orm";
import type { Kami } from "../../framework/kami";
import { emit, executorOf, logEmbed, type LogsState, who } from "./shared";

const flagStarts = new Map<string, number>();

function openSession(kami: Kami, guildId: string, userId: string, channelId: string, joinedAt = Date.now()): void {
  kami.db.insert(voiceSessions).values({ guildId, userId, channelId, joinedAt }).run();
}

function closeSession(kami: Kami, guildId: string, userId: string, at = Date.now()): number | null {
  const open = kami.db
    .select()
    .from(voiceSessions)
    .where(and(eq(voiceSessions.guildId, guildId), eq(voiceSessions.userId, userId), isNull(voiceSessions.leftAt)))
    .all();
  let duration: number | null = null;
  for (const s of open) {
    const d = Math.max(0, at - s.joinedAt);
    kami.db.update(voiceSessions).set({ leftAt: at, durationMs: d }).where(eq(voiceSessions.id, s.id)).run();
    duration = d;
  }
  return duration;
}

function flagChange(key: string, on: boolean): number | null {
  if (on) {
    flagStarts.set(key, Date.now());
    return null;
  }
  const start = flagStarts.get(key);
  flagStarts.delete(key);
  return start ? Date.now() - start : null;
}

const FLAGS: {
  prop: "selfMute" | "selfDeaf" | "serverMute" | "serverDeaf" | "streaming" | "selfVideo";
  on: string;
  off: string;
  titleOn: string;
  titleOff: string;
  audit?: string;
}[] = [
  { prop: "selfMute", on: "s'est rendu muet", off: "n'est plus muet", titleOn: "🎙️ Micro coupé", titleOff: "🎙️ Micro réactivé" },
  { prop: "selfDeaf", on: "s'est mis en sourdine", off: "n'est plus en sourdine", titleOn: "🎧 Sourdine activée", titleOff: "🎧 Sourdine désactivée" },
  { prop: "serverMute", on: "a été rendu muet par le serveur", off: "n'est plus muet (serveur)", titleOn: "🔇 Muet (serveur)", titleOff: "🔇 Muet levé (serveur)", audit: "mute" },
  { prop: "serverDeaf", on: "a été mis en sourdine par le serveur", off: "n'est plus en sourdine (serveur)", titleOn: "🔕 Sourdine (serveur)", titleOff: "🔕 Sourdine levée (serveur)", audit: "deaf" },
  { prop: "streaming", on: "a lancé un stream", off: "a arrêté son stream", titleOn: "📺 Stream lancé", titleOff: "📺 Stream arrêté" },
  { prop: "selfVideo", on: "a activé sa caméra", off: "a coupé sa caméra", titleOn: "📷 Caméra activée", titleOff: "📷 Caméra coupée" },
];

async function onVoice(kami: Kami, state: LogsState, before: VoiceState, after: VoiceState): Promise<void> {
  const member = after.member ?? before.member;
  if (!member) return;
  const guild = after.guild;
  const user = member.user;
  const ctx = { isBot: user.bot };
  if (user.bot && kami.settings.section(guild.id, "logs").ignoreBots) return;
  const base = { guildId: guild.id, category: "voice" as const, targetId: user.id };

  if (!before.channelId && after.channelId) {
    openSession(kami, guild.id, user.id, after.channelId);
    await emit(kami, {
      ...base,
      event: "voice_join",
      summary: `${user.tag} a rejoint 🔊 <#${after.channelId}>`,
      channelId: after.channelId,
      embed: logEmbed("voice", { title: "🔊 Arrivée en vocal", author: user, description: `${who(user)} a rejoint <#${after.channelId}>`, ids: { Membre: user.id, Salon: after.channelId } }),
    }, ctx);
    return;
  }

  if (before.channelId && !after.channelId) {
    const duration = closeSession(kami, guild.id, user.id);
    for (const f of FLAGS) flagStarts.delete(`${guild.id}:${user.id}:${f.prop}`);
    const executor = await state.aggregated.detect(guild, AuditLogEvent.MemberDisconnect, () => true);
    await emit(kami, {
      ...base,
      event: executor ? "voice_disconnect" : "voice_leave",
      summary: `${user.tag} a quitté 🔊 <#${before.channelId}>${executor ? ` (déconnecté par ${executor.tag})` : ""}${duration ? ` après ${formatDuration(duration)}` : ""}`,
      actorId: executor?.id ?? null,
      channelId: before.channelId,
      data: { durationMs: duration },
      embed: logEmbed("voice", {
        title: executor ? "⛔ Déconnecté du vocal" : "🔈 Départ du vocal",
        author: user,
        color: executor ? 0xef4444 : 0x64748b,
        description: `${who(user)} a quitté <#${before.channelId}>`,
        fields: [
          { name: "Durée", value: duration ? formatDuration(duration) : "*inconnue*", inline: true },
          ...(executor ? [{ name: "Déconnecté par", value: who(executor), inline: true }] : []),
        ],
        ids: { Membre: user.id, Salon: before.channelId },
      }),
    }, ctx);
    return;
  }

  if (before.channelId && after.channelId && before.channelId !== after.channelId) {
    const duration = closeSession(kami, guild.id, user.id);
    openSession(kami, guild.id, user.id, after.channelId);
    const executor = await state.aggregated.detect(guild, AuditLogEvent.MemberMove, (_e, extra) => extra.channel?.id === after.channelId);
    await emit(kami, {
      ...base,
      event: executor ? "voice_moved" : "voice_switch",
      summary: `${user.tag} : 🔊 <#${before.channelId}> → <#${after.channelId}>${executor ? ` (déplacé par ${executor.tag})` : ""}`,
      actorId: executor?.id ?? null,
      channelId: after.channelId,
      data: { from: before.channelId, to: after.channelId, durationMs: duration },
      embed: logEmbed("voice", {
        title: executor ? "↔️ Déplacé en vocal" : "↔️ Changement de salon vocal",
        author: user,
        description: `${who(user)} : <#${before.channelId}> → <#${after.channelId}>`,
        fields: [
          { name: "Temps dans l'ancien salon", value: duration ? formatDuration(duration) : "*inconnu*", inline: true },
          ...(executor ? [{ name: "Déplacé par", value: who(executor), inline: true }] : []),
        ],
        ids: { Membre: user.id, De: before.channelId, Vers: after.channelId },
      }),
    }, ctx);
    return;
  }

  if (!after.channelId) return;
  for (const f of FLAGS) {
    const was = !!before[f.prop];
    const now = !!after[f.prop];
    if (was === now) continue;
    const duration = flagChange(`${guild.id}:${user.id}:${f.prop}`, now);
    let executorText: string | null = null;
    let executorId: string | null = null;
    if (f.audit) {
      const entry = await state.audit.wait(guild.id, [AuditLogEvent.MemberUpdate], (e) => e.targetId === user.id && e.changes.some((c) => c.key === f.audit), 2000);
      const executor = await executorOf(kami, entry);
      if (executor) {
        executorText = who(executor);
        executorId = executor.id;
      }
    }
    await emit(kami, {
      ...base,
      event: `voice_${f.prop}_${now ? "on" : "off"}`,
      summary: `${user.tag} ${now ? f.on : f.off} dans <#${after.channelId}>${duration ? ` (${formatDuration(duration)})` : ""}`,
      actorId: executorId,
      channelId: after.channelId,
      data: { durationMs: duration },
      embed: logEmbed("voice", {
        title: now ? f.titleOn : f.titleOff,
        author: user,
        description: `${who(user)} ${now ? f.on : f.off} dans <#${after.channelId}>`,
        fields: [
          ...(duration ? [{ name: "Durée", value: formatDuration(duration), inline: true }] : []),
          ...(executorText ? [{ name: "Par", value: executorText, inline: true }] : []),
        ],
        ids: { Membre: user.id, Salon: after.channelId },
      }),
    }, ctx);
  }
}

export function reconcileVoiceSessions(kami: Kami, state: LogsState): void {
  const open = kami.db.select().from(voiceSessions).where(isNull(voiceSessions.leftAt)).all();
  const openKeys = new Set<string>();
  for (const s of open) {
    const guild = kami.client.guilds.cache.get(s.guildId);
    const current = guild?.voiceStates.cache.get(s.userId)?.channelId ?? null;
    if (current === s.channelId) {
      openKeys.add(`${s.guildId}:${s.userId}`);
      continue;
    }
    const leftAt = Math.max(s.joinedAt, state.startedAt);
    kami.db.update(voiceSessions).set({ leftAt, durationMs: leftAt - s.joinedAt }).where(eq(voiceSessions.id, s.id)).run();
  }
  for (const guild of kami.client.guilds.cache.values()) {
    for (const vs of guild.voiceStates.cache.values()) {
      if (!vs.channelId || openKeys.has(`${guild.id}:${vs.id}`)) continue;
      if (vs.member?.user.bot && kami.settings.section(guild.id, "logs").ignoreBots) continue;
      openSession(kami, guild.id, vs.id, vs.channelId);
    }
  }
}

export function setupVoiceLogs(kami: Kami, state: LogsState): void {
  kami.client.on(Events.VoiceStateUpdate, (b, a) => void onVoice(kami, state, b, a).catch((err) => kami.log.warn({ err }, "Log vocal impossible")));
}
