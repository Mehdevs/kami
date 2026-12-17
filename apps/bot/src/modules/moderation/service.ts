import { canActOn, formatDuration, parseDuration, PermLevel } from "@kami/core";
import { type SanctionSource, type SanctionType, sanctions } from "@kami/core/db";
import type { Guild, GuildMember, User } from "discord.js";
import { and, count, eq, gte, inArray, isNotNull, lte } from "drizzle-orm";
import { COLORS } from "../../framework/embeds";
import type { Kami } from "../../framework/kami";
import { canManageMember, derank as derankMember, safeDm, ts } from "../../framework/util";
import { thresholdFor, warnWindowStart } from "./thresholds";

export class ModerationError extends Error {}

export const MAX_TIMEOUT_MS = 28 * 86_400_000;

export const TYPE_LABEL: Record<SanctionType, string> = {
  warn: "Avertissement",
  timeout: "Exclusion temporaire",
  mute: "Mute (rôle)",
  unmute: "Unmute",
  kick: "Expulsion",
  ban: "Bannissement",
  tempban: "Bannissement temporaire",
  unban: "Débannissement",
  derank: "Derank",
  blacklist: "Blacklist",
};

export interface ActInput {
  guild: Guild;
  targetId: string;
  moderatorId: string;
  reason?: string | null;
  durationMs?: number | null;
  source: SanctionSource;
  deleteMessageSeconds?: number;
}

export interface ActResult {
  caseId: number | null;
  message: string;
}

type SanctionRow = typeof sanctions.$inferSelect;

function modSettings(kami: Kami, guildId: string) {
  return kami.settings.section(guildId, "moderation");
}

function actorLevel(kami: Kami, guild: Guild, moderatorId: string, source: SanctionSource): PermLevel {
  const level = kami.perms.levelOfUser(guild, moderatorId);
  if (source === "dashboard" || source === "auto-warn" || source === "antiraid") return Math.max(level, PermLevel.BotOwner);
  return level;
}

async function checkTarget(kami: Kami, input: ActInput, opts: { needMember: boolean; botManage: boolean }): Promise<GuildMember | null> {
  const { guild, targetId, moderatorId } = input;
  if (targetId === moderatorId) throw new ModerationError("Tu ne peux pas te sanctionner toi-même.");
  if (targetId === guild.ownerId) throw new ModerationError("Impossible d'agir sur le propriétaire du serveur.");
  if (targetId === kami.client.user?.id) throw new ModerationError("Je ne vais pas me sanctionner moi-même.");
  const member = await guild.members.fetch(targetId).catch(() => null);
  if (opts.needMember && !member) throw new ModerationError("Ce membre n'est pas sur le serveur.");
  const level = actorLevel(kami, guild, moderatorId, input.source);
  const targetLevel = member ? kami.perms.levelOf(member) : kami.perms.levelOfUser(guild, targetId);
  if (!canActOn(level, targetLevel)) throw new ModerationError("Tu ne peux pas agir sur un membre de niveau égal ou supérieur au tien.");
  if (member && level < PermLevel.BotOwner) {
    const actor = guild.members.cache.get(moderatorId) ?? (await guild.members.fetch(moderatorId).catch(() => null));
    if (actor && actor.roles.highest.comparePositionTo(member.roles.highest) <= 0) {
      throw new ModerationError("Le rôle le plus haut de ce membre est supérieur ou égal au tien.");
    }
  }
  if (opts.botManage && member && !canManageMember(member)) throw new ModerationError("Je ne peux pas agir sur ce membre : son rôle est au-dessus du mien.");
  return member;
}

function requireReason(kami: Kami, input: ActInput): void {
  if (input.source === "command" && modSettings(kami, input.guild.id).requireReason && !input.reason?.trim()) {
    throw new ModerationError("Une raison est obligatoire sur ce serveur.");
  }
}

function auditReason(kami: Kami, input: ActInput): string {
  const mod = kami.client.users.cache.get(input.moderatorId)?.tag ?? (input.source === "dashboard" ? `dashboard (${input.moderatorId})` : input.moderatorId);
  return `${mod} : ${input.reason?.trim() || "Aucune raison"}`.slice(0, 512);
}

function createCase(kami: Kami, input: ActInput, type: SanctionType, extra: { active?: boolean; expiresAt?: number | null } = {}): SanctionRow {
  return kami.db
    .insert(sanctions)
    .values({
      guildId: input.guild.id,
      userId: input.targetId,
      moderatorId: input.moderatorId,
      type,
      reason: input.reason?.trim() || null,
      durationMs: input.durationMs ?? null,
      expiresAt: extra.expiresAt ?? null,
      active: extra.active ?? true,
      source: input.source,
    })
    .returning()
    .get();
}

function deactivate(kami: Kami, guildId: string, userId: string, types: SanctionType[], revokedBy?: string): void {
  kami.db
    .update(sanctions)
    .set({ active: false, ...(revokedBy ? { revokedBy, revokedAt: Date.now() } : {}) })
    .where(and(eq(sanctions.guildId, guildId), eq(sanctions.userId, userId), eq(sanctions.active, true), inArray(sanctions.type, types)))
    .run();
}

async function userTag(kami: Kami, id: string): Promise<string> {
  const u = kami.client.users.cache.get(id) ?? (await kami.client.users.fetch(id).catch(() => null));
  return u ? u.tag : id;
}

async function logCase(kami: Kami, guild: Guild, row: SanctionRow, note?: string): Promise<void> {
  const tag = await userTag(kami, row.userId);
  const embed = kami.embeds
    .base(guild.id)
    .setColor(["ban", "tempban", "kick", "blacklist"].includes(row.type) ? COLORS.error : row.type === "unban" || row.type === "unmute" ? COLORS.success : COLORS.warn)
    .setTitle(`${TYPE_LABEL[row.type]} | Cas #${row.id}`)
    .addFields(
      { name: "Membre", value: `<@${row.userId}> (${tag} • \`${row.userId}\`)`, inline: false },
      { name: "Modérateur", value: row.source === "dashboard" ? `Dashboard (<@${row.moderatorId}>)` : `<@${row.moderatorId}>`, inline: true },
      { name: "Source", value: row.source, inline: true },
      { name: "Raison", value: row.reason ?? "Aucune raison", inline: false },
    )
    .setTimestamp(row.createdAt);
  if (row.durationMs) embed.addFields({ name: "Durée", value: formatDuration(row.durationMs), inline: true });
  if (row.expiresAt) embed.addFields({ name: "Fin", value: ts(row.expiresAt, "R"), inline: true });
  if (note) embed.addFields({ name: "Note", value: note.slice(0, 1024) });
  await kami.logger.log({
    guildId: guild.id,
    category: "moderation",
    event: row.type,
    summary: `${TYPE_LABEL[row.type]} (cas #${row.id}) : ${tag} par <@${row.moderatorId}> — ${row.reason ?? "Aucune raison"}`.slice(0, 1000),
    actorId: /^\d+$/.test(row.moderatorId) ? row.moderatorId : null,
    targetId: row.userId,
    data: { caseId: row.id, type: row.type, durationMs: row.durationMs, source: row.source, note: note ?? null },
    embed,
  });
}

async function notify(kami: Kami, guild: Guild, user: User, type: SanctionType, reason: string | null | undefined, durationMs?: number | null): Promise<void> {
  if (!modSettings(kami, guild.id).dmOnSanction || user.bot) return;
  const embed = kami.embeds
    .base(guild.id)
    .setColor(COLORS.warn)
    .setTitle(`${TYPE_LABEL[type]} sur ${guild.name}`)
    .addFields({ name: "Raison", value: reason?.trim() || "Aucune raison" });
  if (durationMs) embed.addFields({ name: "Durée", value: formatDuration(durationMs) });
  await safeDm(user, { embeds: [embed] });
}

function durationText(ms?: number | null): string {
  return ms ? ` pendant **${formatDuration(ms)}**` : "";
}

export async function ban(kami: Kami, input: ActInput): Promise<ActResult> {
  requireReason(kami, input);
  const member = await checkTarget(kami, input, { needMember: false, botManage: true });
  const user = member?.user ?? (await kami.client.users.fetch(input.targetId).catch(() => null));
  if (!user) throw new ModerationError("Utilisateur introuvable.");
  if (member) await notify(kami, input.guild, user, input.durationMs ? "tempban" : "ban", input.reason, input.durationMs);
  await input.guild.bans.create(input.targetId, { reason: auditReason(kami, input), deleteMessageSeconds: input.deleteMessageSeconds ?? 0 });
  deactivate(kami, input.guild.id, input.targetId, ["ban", "tempban"]);
  const row = createCase(kami, input, input.durationMs ? "tempban" : "ban", { expiresAt: input.durationMs ? Date.now() + input.durationMs : null });
  await logCase(kami, input.guild, row);
  return { caseId: row.id, message: `**${user.tag}** a été banni${durationText(input.durationMs)} (cas #${row.id}).` };
}

export async function unban(kami: Kami, input: ActInput): Promise<ActResult> {
  const existing = await input.guild.bans.fetch(input.targetId).catch(() => null);
  if (!existing) throw new ModerationError("Cet utilisateur n'est pas banni.");
  if (kami.perms.isBlacklisted(input.targetId)) throw new ModerationError("Cet utilisateur est blacklist : retire-le d'abord de la blacklist.");
  await input.guild.bans.remove(input.targetId, auditReason(kami, input));
  deactivate(kami, input.guild.id, input.targetId, ["ban", "tempban"], input.moderatorId);
  const row = createCase(kami, input, "unban", { active: false });
  await logCase(kami, input.guild, row);
  return { caseId: row.id, message: `**${existing.user.tag}** a été débanni (cas #${row.id}).` };
}

export async function kick(kami: Kami, input: ActInput): Promise<ActResult> {
  requireReason(kami, input);
  const member = (await checkTarget(kami, input, { needMember: true, botManage: true }))!;
  await notify(kami, input.guild, member.user, "kick", input.reason);
  await member.kick(auditReason(kami, input));
  const row = createCase(kami, input, "kick", { active: false });
  await logCase(kami, input.guild, row);
  return { caseId: row.id, message: `**${member.user.tag}** a été expulsé (cas #${row.id}).` };
}

export async function timeout(kami: Kami, input: ActInput): Promise<ActResult> {
  requireReason(kami, input);
  const member = (await checkTarget(kami, input, { needMember: true, botManage: true }))!;
  const ms = Math.min(input.durationMs ?? MAX_TIMEOUT_MS, MAX_TIMEOUT_MS);
  await member.timeout(ms, auditReason(kami, input));
  await notify(kami, input.guild, member.user, "timeout", input.reason, ms);
  deactivate(kami, input.guild.id, input.targetId, ["timeout", "mute"]);
  const row = createCase(kami, { ...input, durationMs: ms }, "timeout", { expiresAt: Date.now() + ms });
  await logCase(kami, input.guild, row);
  return { caseId: row.id, message: `**${member.user.tag}** est exclu temporairement${durationText(ms)} (cas #${row.id}).` };
}

export async function mute(kami: Kami, input: ActInput): Promise<ActResult> {
  const conf = modSettings(kami, input.guild.id);
  if (conf.muteMode === "timeout") return timeout(kami, input);
  requireReason(kami, input);
  const role = conf.muteRoleId ? input.guild.roles.cache.get(conf.muteRoleId) : null;
  if (!role) throw new ModerationError("Aucun rôle muet configuré : utilise la commande `muterole`.");
  const member = (await checkTarget(kami, input, { needMember: true, botManage: true }))!;
  if (member.roles.cache.has(role.id)) throw new ModerationError("Ce membre est déjà muet.");
  await member.roles.add(role, auditReason(kami, input));
  await notify(kami, input.guild, member.user, "mute", input.reason, input.durationMs);
  deactivate(kami, input.guild.id, input.targetId, ["timeout", "mute"]);
  const row = createCase(kami, input, "mute", { expiresAt: input.durationMs ? Date.now() + input.durationMs : null });
  await logCase(kami, input.guild, row);
  return { caseId: row.id, message: `**${member.user.tag}** est muet${durationText(input.durationMs) || " sans limite de durée"} (cas #${row.id}).` };
}

export async function unmute(kami: Kami, input: ActInput): Promise<ActResult> {
  const member = await input.guild.members.fetch(input.targetId).catch(() => null);
  if (!member) throw new ModerationError("Ce membre n'est pas sur le serveur.");
  const conf = modSettings(kami, input.guild.id);
  const reason = auditReason(kami, input);
  let changed = false;
  if (member.isCommunicationDisabled()) {
    await member.timeout(null, reason);
    changed = true;
  }
  if (conf.muteRoleId && member.roles.cache.has(conf.muteRoleId)) {
    await member.roles.remove(conf.muteRoleId, reason);
    changed = true;
  }
  if (!changed) throw new ModerationError("Ce membre n'est pas muet.");
  deactivate(kami, input.guild.id, input.targetId, ["timeout", "mute"], input.moderatorId);
  const row = createCase(kami, input, "unmute", { active: false });
  await logCase(kami, input.guild, row);
  return { caseId: row.id, message: `**${member.user.tag}** n'est plus muet (cas #${row.id}).` };
}

export function activeWarnCount(kami: Kami, guildId: string, userId: string): number {
  const since = warnWindowStart(modSettings(kami, guildId).warnExpiryDays);
  return (
    kami.db
      .select({ n: count() })
      .from(sanctions)
      .where(and(eq(sanctions.guildId, guildId), eq(sanctions.userId, userId), eq(sanctions.type, "warn"), eq(sanctions.active, true), gte(sanctions.createdAt, since)))
      .get()?.n ?? 0
  );
}

export async function warn(kami: Kami, input: ActInput): Promise<ActResult> {
  if (!input.reason?.trim()) throw new ModerationError("Un avertissement nécessite une raison.");
  const member = (await checkTarget(kami, input, { needMember: true, botManage: false }))!;
  await notify(kami, input.guild, member.user, "warn", input.reason);
  const row = createCase(kami, input, "warn");
  await logCase(kami, input.guild, row);
  const n = activeWarnCount(kami, input.guild.id, input.targetId);
  let message = `**${member.user.tag}** a reçu un avertissement (cas #${row.id}, ${n} actif(s)).`;
  const t = thresholdFor(n, modSettings(kami, input.guild.id).warnThresholds);
  if (t) {
    const auto: ActInput = {
      guild: input.guild,
      targetId: input.targetId,
      moderatorId: kami.client.user!.id,
      reason: `Palier automatique : ${n} avertissements`,
      durationMs: t.duration ? parseDuration(t.duration) : null,
      source: "auto-warn",
    };
    try {
      const res =
        t.action === "timeout" ? await timeout(kami, auto) : t.action === "kick" ? await kick(kami, auto) : await ban(kami, t.action === "ban" ? { ...auto, durationMs: null } : auto);
      message += `\n⚙️ Palier atteint : ${res.message}`;
    } catch (err) {
      message += `\n⚠️ Palier atteint mais sanction impossible : ${(err as Error).message}`;
    }
  }
  return { caseId: row.id, message };
}

export async function derank(kami: Kami, input: ActInput): Promise<ActResult> {
  const member = (await checkTarget(kami, input, { needMember: true, botManage: true }))!;
  const n = await derankMember(member, auditReason(kami, input));
  const row = createCase(kami, input, "derank", { active: false });
  await logCase(kami, input.guild, row, `${n} rôle(s) retiré(s)`);
  return { caseId: row.id, message: `**${member.user.tag}** a été derank : ${n} rôle(s) retiré(s) (cas #${row.id}).` };
}

export async function revokeSanction(kami: Kami, guild: Guild, sanctionId: number, by: string): Promise<string> {
  const row = kami.db.select().from(sanctions).where(eq(sanctions.id, sanctionId)).get();
  if (!row || row.guildId !== guild.id) throw new ModerationError(`Cas #${sanctionId} introuvable sur ce serveur.`);
  if (!row.active) throw new ModerationError(`Le cas #${sanctionId} n'est déjà plus actif.`);
  const reason = `Révocation du cas #${row.id}`;
  if (row.type === "ban" || row.type === "tempban") {
    if (!kami.perms.isBlacklisted(row.userId)) await guild.bans.remove(row.userId, reason).catch(() => {});
  } else if (row.type === "timeout" || row.type === "mute") {
    const member = await guild.members.fetch(row.userId).catch(() => null);
    if (member?.isCommunicationDisabled()) await member.timeout(null, reason).catch(() => {});
    const roleId = modSettings(kami, guild.id).muteRoleId;
    if (member && roleId && member.roles.cache.has(roleId)) await member.roles.remove(roleId, reason).catch(() => {});
  }
  kami.db.update(sanctions).set({ active: false, revokedBy: by, revokedAt: Date.now() }).where(eq(sanctions.id, row.id)).run();
  await kami.logger.log({
    guildId: guild.id,
    category: "moderation",
    event: "revoke",
    summary: `Cas #${row.id} (${TYPE_LABEL[row.type]}) révoqué par <@${by}>`,
    actorId: /^\d+$/.test(by) ? by : null,
    targetId: row.userId,
    data: { caseId: row.id },
  });
  return `Cas #${row.id} (${TYPE_LABEL[row.type]}) révoqué.`;
}

export async function processExpirations(kami: Kami): Promise<void> {
  const due = kami.db
    .select()
    .from(sanctions)
    .where(and(eq(sanctions.active, true), isNotNull(sanctions.expiresAt), lte(sanctions.expiresAt, Date.now()), inArray(sanctions.type, ["tempban", "mute", "timeout"])))
    .all();
  for (const row of due) {
    const guild = kami.client.guilds.cache.get(row.guildId);
    if (!guild) continue;
    kami.db.update(sanctions).set({ active: false }).where(eq(sanctions.id, row.id)).run();
    if (row.type === "timeout") continue;
    let note = "";
    if (row.type === "tempban") {
      if (kami.perms.isBlacklisted(row.userId)) note = "toujours banni (blacklist)";
      else note = (await guild.bans.remove(row.userId, `Fin du bannissement temporaire (cas #${row.id})`).then(() => "débanni").catch(() => "déjà débanni"));
    } else {
      const roleId = modSettings(kami, guild.id).muteRoleId;
      const member = await guild.members.fetch(row.userId).catch(() => null);
      if (member && roleId && member.roles.cache.has(roleId)) await member.roles.remove(roleId, `Fin du mute (cas #${row.id})`).catch(() => {});
      note = "rôle muet retiré";
    }
    await kami.logger.log({
      guildId: guild.id,
      category: "moderation",
      event: `${row.type}_expired`,
      summary: `Fin de sanction : ${TYPE_LABEL[row.type]} de <@${row.userId}> (cas #${row.id}) — ${note}`,
      targetId: row.userId,
      data: { caseId: row.id },
    });
  }
}

export async function reapplyMuteRole(kami: Kami, member: GuildMember): Promise<void> {
  const roleId = modSettings(kami, member.guild.id).muteRoleId;
  if (!roleId) return;
  const active = kami.db
    .select()
    .from(sanctions)
    .where(and(eq(sanctions.guildId, member.guild.id), eq(sanctions.userId, member.id), eq(sanctions.type, "mute"), eq(sanctions.active, true)))
    .get();
  if (!active || (active.expiresAt && active.expiresAt <= Date.now())) return;
  await member.roles.add(roleId, `Mute toujours actif (cas #${active.id})`).catch(() => {});
}

export function sanctionsOf(kami: Kami, guildId: string, userId: string): SanctionRow[] {
  return kami.db
    .select()
    .from(sanctions)
    .where(and(eq(sanctions.guildId, guildId), eq(sanctions.userId, userId)))
    .orderBy(sanctions.id)
    .all()
    .reverse();
}

export function clearWarns(kami: Kami, guildId: string, userId: string, by: string): number {
  const rows = kami.db
    .update(sanctions)
    .set({ active: false, revokedBy: by, revokedAt: Date.now() })
    .where(and(eq(sanctions.guildId, guildId), eq(sanctions.userId, userId), eq(sanctions.type, "warn"), eq(sanctions.active, true)))
    .returning({ id: sanctions.id })
    .all();
  return rows.length;
}
