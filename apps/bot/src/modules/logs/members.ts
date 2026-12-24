import { formatDuration } from "@kami/core";
import { AuditLogEvent, Events, type GuildMember, type PartialGuildMember, type PartialUser, type User } from "discord.js";
import type { Kami } from "../../framework/kami";
import { ts } from "../../framework/util";
import { clip } from "./diff";
import { emit, executorOf, isSelf, logEmbed, type LogsState, who } from "./shared";

const DAY = 86_400_000;

async function onJoin(kami: Kami, member: GuildMember): Promise<void> {
  const age = Date.now() - member.user.createdTimestamp;
  const alertDays = kami.settings.section(member.guild.id, "logs").newAccountAlertDays;
  const young = alertDays > 0 && age < alertDays * DAY;
  const embed = logEmbed("members", {
    title: member.user.bot ? "🤖 Bot ajouté" : "📥 Membre arrivé",
    author: member.user,
    thumbnail: member.user.displayAvatarURL({ size: 128 }),
    color: young ? 0xf59e0b : undefined,
    description: `${who(member.user)} a rejoint le serveur.${young ? `\n⚠️ **Compte récent** (moins de ${alertDays} jour(s)).` : ""}`,
    fields: [
      { name: "Compte créé", value: `${ts(member.user.createdTimestamp)} (${ts(member.user.createdTimestamp, "R")})`, inline: true },
      { name: "Âge du compte", value: formatDuration(age), inline: true },
      { name: "Membres", value: String(member.guild.memberCount), inline: true },
      ...(member.pending ? [{ name: "Filtrage d'adhésion", value: "En attente d'acceptation des règles", inline: true }] : []),
    ],
    ids: { Membre: member.id },
  });
  await emit(kami, {
    guildId: member.guild.id,
    category: "members",
    event: "member_join",
    summary: `${member.user.tag} a rejoint le serveur${young ? " (compte récent)" : ""}`,
    targetId: member.id,
    data: { accountCreatedAt: member.user.createdTimestamp, young, bot: member.user.bot, memberCount: member.guild.memberCount },
    embed,
  });
}

async function onLeave(kami: Kami, state: LogsState, member: GuildMember | PartialGuildMember): Promise<void> {
  const removed = await state.audit.wait(member.guild.id, [AuditLogEvent.MemberKick, AuditLogEvent.MemberBanAdd], (e) => e.targetId === member.id, 3000);
  if (removed) return;
  const user = member.user ?? (await kami.client.users.fetch(member.id).catch(() => null));
  const roles = member.partial ? null : member.roles.cache.filter((r) => r.id !== member.guild.id).sort((a, b) => b.position - a.position);
  const embed = logEmbed("members", {
    title: "📤 Membre parti",
    author: user,
    thumbnail: user?.displayAvatarURL({ size: 128 }),
    color: 0x64748b,
    description: `${who(user, member.id)} a quitté le serveur.`,
    fields: [
      { name: "Arrivé", value: member.joinedTimestamp ? `${ts(member.joinedTimestamp)} (${formatDuration(Date.now() - member.joinedTimestamp)} sur le serveur)` : "*inconnu*" },
      { name: `Rôles (${roles?.size ?? "?"})`, value: roles ? clip(roles.map((r) => `<@&${r.id}>`).join(" ") || "*aucun*") : "*inconnus (membre non en cache)*" },
      { name: "Membres", value: String(member.guild.memberCount), inline: true },
    ],
    ids: { Membre: member.id },
  });
  await emit(kami, {
    guildId: member.guild.id,
    category: "members",
    event: "member_leave",
    summary: `${user?.tag ?? member.id} a quitté le serveur`,
    targetId: member.id,
    data: { roles: roles?.map((r) => r.id) ?? null, joinedAt: member.joinedTimestamp },
    embed,
  });
}

async function onMemberUpdate(kami: Kami, state: LogsState, before: GuildMember | PartialGuildMember, after: GuildMember): Promise<void> {
  const guildId = after.guild.id;

  if (!before.partial && before.nickname !== after.nickname) {
    const entry = await state.audit.wait(guildId, [AuditLogEvent.MemberUpdate], (e) => e.targetId === after.id && e.changes.some((c) => c.key === "nick"), 2000);
    const executor = await executorOf(kami, entry);
    const byOther = executor && executor.id !== after.id;
    await emit(kami, {
      guildId,
      category: "members",
      event: "member_nickname",
      summary: `Pseudo de ${after.user.tag} : ${before.nickname ?? "(aucun)"} → ${after.nickname ?? "(aucun)"}`,
      actorId: executor?.id ?? after.id,
      targetId: after.id,
      data: { before: before.nickname, after: after.nickname },
      embed: logEmbed("members", {
        title: "🏷️ Pseudo modifié",
        author: after.user,
        fields: [
          { name: "Avant", value: before.nickname ?? "*aucun*", inline: true },
          { name: "Après", value: after.nickname ?? "*aucun*", inline: true },
          ...(byOther ? [{ name: "Modifié par", value: who(executor), inline: true }] : []),
        ],
        ids: { Membre: after.id },
      }),
    });
  }

  if (!before.partial && before.avatar !== after.avatar) {
    await emit(kami, {
      guildId,
      category: "members",
      event: "member_server_avatar",
      summary: `${after.user.tag} a changé son avatar de serveur`,
      targetId: after.id,
      embed: logEmbed("members", {
        title: "🖼️ Avatar de serveur modifié",
        author: after.user,
        description: who(after.user),
        thumbnail: after.avatarURL({ size: 256 }) ?? after.user.displayAvatarURL({ size: 256 }),
        ids: { Membre: after.id },
      }),
    });
  }

  if (!before.partial && before.pending && !after.pending) {
    await emit(kami, {
      guildId,
      category: "members",
      event: "member_screening_passed",
      summary: `${after.user.tag} a accepté les règles (filtrage d'adhésion)`,
      targetId: after.id,
      embed: logEmbed("members", { title: "✅ Filtrage d'adhésion validé", author: after.user, description: `${who(after.user)} a accepté les règles du serveur.`, ids: { Membre: after.id } }),
    });
  }

  if (!before.partial) {
    const added = after.roles.cache.filter((r) => !before.roles.cache.has(r.id));
    const removed = before.roles.cache.filter((r) => !after.roles.cache.has(r.id));
    if (added.size || removed.size) {
      const entry = await state.audit.wait(guildId, [AuditLogEvent.MemberRoleUpdate], (e) => e.targetId === after.id, 2500);
      const executor = await executorOf(kami, entry);
      const lines = [...added.map((r) => `➕ <@&${r.id}>`), ...removed.map((r) => `➖ <@&${r.id}>`)];
      await emit(kami, {
        guildId,
        category: "roles",
        event: "member_roles",
        summary: `Rôles de ${after.user.tag} : ${[...added.map((r) => `+${r.name}`), ...removed.map((r) => `-${r.name}`)].join(", ")}${executor ? ` (par ${executor.tag})` : ""}`,
        actorId: executor?.id ?? null,
        targetId: after.id,
        data: { added: added.map((r) => r.id), removed: removed.map((r) => r.id) },
        embed: logEmbed("roles", {
          title: "🎭 Rôles du membre modifiés",
          author: after.user,
          description: `${who(after.user)}\n\n${clip(lines.join("\n"), 3500)}`,
          fields: [{ name: "Par", value: executor ? who(executor) : isSelf(kami, entry?.executorId) ? "Fucord" : "*inconnu (règle d'onboarding, rôle-menu ou journal d'audit indisponible)*" }],
          ids: { Membre: after.id, Exécuteur: executor?.id },
        }),
      });
    }
  }

  const wasBoosting = !before.partial && !!before.premiumSinceTimestamp;
  const isBoosting = !!after.premiumSinceTimestamp;
  if (!before.partial && wasBoosting !== isBoosting) {
    await emit(kami, {
      guildId,
      category: "boosts",
      event: isBoosting ? "boost_start" : "boost_end",
      summary: `${after.user.tag} ${isBoosting ? "boost le serveur" : "ne boost plus le serveur"} (${after.guild.premiumSubscriptionCount ?? 0} boosts)`,
      targetId: after.id,
      embed: logEmbed("boosts", {
        title: isBoosting ? "💎 Nouveau boost" : "💔 Boost terminé",
        author: after.user,
        description: `${who(after.user)} ${isBoosting ? "boost désormais le serveur !" : "ne boost plus le serveur."}`,
        fields: [
          { name: "Boosts du serveur", value: String(after.guild.premiumSubscriptionCount ?? 0), inline: true },
          { name: "Niveau", value: String(after.guild.premiumTier), inline: true },
        ],
        ids: { Membre: after.id },
      }),
    });
  }
}

async function onUserUpdate(kami: Kami, before: User | PartialUser, after: User): Promise<void> {
  if (before.partial) return;
  const changes: { name: string; value: string; inline?: boolean }[] = [];
  if (before.username !== after.username) changes.push({ name: "Nom d'utilisateur", value: `${before.username} → ${after.username}` });
  if (before.globalName !== after.globalName) changes.push({ name: "Nom d'affichage", value: `${before.globalName ?? "*aucun*"} → ${after.globalName ?? "*aucun*"}` });
  const avatarChanged = before.avatar !== after.avatar;
  if (avatarChanged) changes.push({ name: "Avatar", value: "Nouvel avatar (miniature)" });
  if (!changes.length) return;
  for (const guild of kami.client.guilds.cache.values()) {
    if (!guild.members.cache.has(after.id)) continue;
    await emit(kami, {
      guildId: guild.id,
      category: "members",
      event: "user_update",
      summary: `${after.tag} a modifié son profil (${changes.map((c) => c.name.toLowerCase()).join(", ")})`,
      targetId: after.id,
      data: { username: [before.username, after.username], globalName: [before.globalName, after.globalName], avatarChanged },
      embed: logEmbed("members", {
        title: "👤 Profil modifié",
        author: after,
        description: who(after),
        thumbnail: avatarChanged ? after.displayAvatarURL({ size: 256 }) : null,
        fields: changes,
        ids: { Utilisateur: after.id },
      }),
    });
  }
}

export function setupMemberLogs(kami: Kami, state: LogsState): void {
  const warn = (what: string) => (err: unknown) => kami.log.warn({ err }, `Log ${what} impossible`);
  kami.client.on(Events.GuildMemberAdd, (m) => void onJoin(kami, m).catch(warn("d'arrivée")));
  kami.client.on(Events.GuildMemberRemove, (m) => void onLeave(kami, state, m).catch(warn("de départ")));
  kami.client.on(Events.GuildMemberUpdate, (b, a) => void onMemberUpdate(kami, state, b, a).catch(warn("de membre")));
  kami.client.on(Events.UserUpdate, (b, a) => void onUserUpdate(kami, b, a).catch(warn("de profil")));
}
