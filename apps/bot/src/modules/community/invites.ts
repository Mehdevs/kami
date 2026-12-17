import { PermLevel, renderTemplate } from "@kami/core";
import { inviteBonus, inviteCache, type JoinType, memberInvites, rewards } from "@kami/core/db";
import { type Guild, type GuildMember, type Invite, type PartialGuildMember, PermissionFlagsBits } from "discord.js";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import type { Kami } from "../../framework/kami";
import type { Command } from "../../framework/types";
import { ts } from "../../framework/util";
import { detectUsedInvite, type InviteCounts, type InviteSnapshot, inviteTotal } from "./logic";
import { icon } from "../../ui/icons";
import { assignableRoleError, communityCard, type InviterInfo, sendableChannel, syncRewards, templateVars, v2Message } from "./shared";

interface CachedInvite extends InviteSnapshot {
  inviterId: string | null;
}

export class InviteTracker {
  private cache = new Map<string, Map<string, CachedInvite>>();
  private vanity = new Map<string, number>();
  private vanished = new Map<string, { snap: InviteSnapshot; at: number }[]>();
  private locks = new Map<string, Promise<unknown>>();

  constructor(private kami: Kami) {}

  private async fetchInvites(guild: Guild): Promise<Map<string, CachedInvite> | null> {
    if (!guild.members.me?.permissions.has(PermissionFlagsBits.ManageGuild)) return null;
    const invites = await guild.invites.fetch({ cache: false }).catch(() => null);
    if (!invites) return null;
    return new Map(invites.map((i) => [i.code, { code: i.code, uses: i.uses ?? 0, maxUses: i.maxUses ?? 0, inviterId: i.inviterId ?? null }]));
  }

  private async fetchVanity(guild: Guild): Promise<number | null> {
    if (!guild.vanityURLCode || !guild.members.me?.permissions.has(PermissionFlagsBits.ManageGuild)) return null;
    const data = await guild.fetchVanityData().catch(() => null);
    return data?.uses ?? null;
  }

  private persist(guildId: string, map: Map<string, CachedInvite>): void {
    this.kami.db.transaction((tx) => {
      tx.delete(inviteCache).where(eq(inviteCache.guildId, guildId)).run();
      for (const inv of map.values()) {
        tx.insert(inviteCache).values({ guildId, code: inv.code, inviterId: inv.inviterId, uses: inv.uses, maxUses: inv.maxUses }).run();
      }
    });
  }

  async sync(guild: Guild): Promise<void> {
    const map = await this.fetchInvites(guild);
    if (map) {
      this.cache.set(guild.id, map);
      this.persist(guild.id, map);
    }
    const vanity = await this.fetchVanity(guild);
    if (vanity !== null) this.vanity.set(guild.id, vanity);
  }

  onCreate(invite: Invite): void {
    if (!invite.guild) return;
    const map = this.cache.get(invite.guild.id) ?? new Map<string, CachedInvite>();
    const snap = { code: invite.code, uses: invite.uses ?? 0, maxUses: invite.maxUses ?? 0, inviterId: invite.inviterId ?? null };
    map.set(invite.code, snap);
    this.cache.set(invite.guild.id, map);
    this.kami.db
      .insert(inviteCache)
      .values({ guildId: invite.guild.id, code: snap.code, inviterId: snap.inviterId, uses: snap.uses, maxUses: snap.maxUses })
      .onConflictDoUpdate({ target: [inviteCache.guildId, inviteCache.code], set: { uses: snap.uses, maxUses: snap.maxUses } })
      .run();
  }

  onDelete(invite: Invite): void {
    if (!invite.guild) return;
    const map = this.cache.get(invite.guild.id);
    const snap = map?.get(invite.code);
    if (snap) {
      const list = (this.vanished.get(invite.guild.id) ?? []).filter((v) => Date.now() - v.at < 15_000);
      list.push({ snap, at: Date.now() });
      this.vanished.set(invite.guild.id, list);
      map!.delete(invite.code);
    }
    this.kami.db.delete(inviteCache).where(and(eq(inviteCache.guildId, invite.guild.id), eq(inviteCache.code, invite.code))).run();
  }

  /** Les arrivées simultanées sont traitées l'une après l'autre pour que la comparaison des compteurs reste fiable. */
  resolveJoin(member: GuildMember): Promise<{ code: string | null; inviterId: string | null; viaVanity: boolean }> {
    const guildId = member.guild.id;
    const previous = this.locks.get(guildId) ?? Promise.resolve();
    const next = previous.catch(() => {}).then(() => this.doResolve(member));
    this.locks.set(guildId, next);
    return next;
  }

  private async doResolve(member: GuildMember) {
    const guild = member.guild;
    const before = this.cache.get(guild.id) ?? new Map<string, CachedInvite>();
    const after = await this.fetchInvites(guild);
    const vanished = (this.vanished.get(guild.id) ?? []).filter((v) => Date.now() - v.at < 15_000).map((v) => v.snap);
    let code: string | null = null;
    let inviterId: string | null = null;
    if (after) {
      code = detectUsedInvite(before, after, vanished);
      if (code) {
        inviterId = (after.get(code) ?? before.get(code) ?? null)?.inviterId ?? null;
        this.vanished.set(guild.id, (this.vanished.get(guild.id) ?? []).filter((v) => v.snap.code !== code));
      }
      this.cache.set(guild.id, after);
      this.persist(guild.id, after);
    }
    let viaVanity = false;
    if (!code) {
      const prev = this.vanity.get(guild.id);
      const now = await this.fetchVanity(guild);
      if (now !== null) {
        if (prev !== undefined && now > prev) viaVanity = true;
        this.vanity.set(guild.id, now);
      }
    }
    return { code, inviterId, viaVanity };
  }
}

export function inviteCounts(kami: Kami, guildId: string, userId: string): InviteCounts {
  const base = and(eq(memberInvites.guildId, guildId), eq(memberInvites.inviterId, userId));
  const row = kami.db
    .select({
      normal: sql<number>`coalesce(sum(case when ${memberInvites.type} = 'normal' then 1 else 0 end), 0)`,
      left: sql<number>`coalesce(sum(case when ${memberInvites.type} = 'normal' and ${memberInvites.leftAt} is not null then 1 else 0 end), 0)`,
      fake: sql<number>`coalesce(sum(case when ${memberInvites.type} = 'fake' then 1 else 0 end), 0)`,
    })
    .from(memberInvites)
    .where(base)
    .get();
  const bonus = kami.db.select().from(inviteBonus).where(and(eq(inviteBonus.guildId, guildId), eq(inviteBonus.userId, userId))).get()?.bonus ?? 0;
  return { normal: Number(row?.normal ?? 0), left: Number(row?.left ?? 0), fake: Number(row?.fake ?? 0), bonus };
}

export function inviteTotalOf(kami: Kami, guildId: string, userId: string): number {
  return inviteTotal(inviteCounts(kami, guildId, userId));
}

export function inviteLeaderboard(kami: Kami, guildId: string): { userId: string; total: number; counts: InviteCounts }[] {
  const ids = new Set<string>();
  for (const r of kami.db.selectDistinct({ id: memberInvites.inviterId }).from(memberInvites).where(and(eq(memberInvites.guildId, guildId), isNotNull(memberInvites.inviterId))).all()) {
    if (r.id) ids.add(r.id);
  }
  for (const r of kami.db.select().from(inviteBonus).where(eq(inviteBonus.guildId, guildId)).all()) ids.add(r.userId);
  return [...ids]
    .map((userId) => {
      const counts = inviteCounts(kami, guildId, userId);
      return { userId, counts, total: inviteTotal(counts) };
    })
    .sort((a, b) => b.total - a.total);
}

async function inviterInfo(kami: Kami, guild: Guild, inviterId: string | null, type: string, code: string | null): Promise<InviterInfo> {
  if (!inviterId) return { inviterId: null, inviterTag: null, invites: null, code, type };
  const user = await kami.client.users.fetch(inviterId).catch(() => null);
  return { inviterId, inviterTag: user?.tag ?? inviterId, invites: inviteTotalOf(kami, guild.id, inviterId), code, type };
}

async function rewardInviter(kami: Kami, guild: Guild, inviterId: string | null): Promise<void> {
  if (!inviterId) return;
  const member = await guild.members.fetch(inviterId).catch(() => null);
  if (member) await syncRewards(kami, member, "invite", inviteTotalOf(kami, guild.id, inviterId));
}

export async function handleInviteJoin(kami: Kami, tracker: InviteTracker, member: GuildMember): Promise<InviterInfo> {
  const settings = kami.settings.section(member.guild.id, "invites");
  const { code, inviterId, viaVanity } = await tracker.resolveJoin(member);
  const ageDays = (Date.now() - member.user.createdTimestamp) / 86_400_000;
  let type: JoinType = "normal";
  if (member.user.bot) type = "bot";
  else if (viaVanity) type = "vanity";
  else if (!inviterId) type = "unknown";
  else if (settings.fakeAccountAgeDays > 0 && ageDays < settings.fakeAccountAgeDays) type = "fake";
  if (inviterId === member.id) type = "fake";

  kami.db
    .insert(memberInvites)
    .values({ guildId: member.guild.id, userId: member.id, inviterId, code, type, joinedAt: Date.now(), leftAt: null })
    .onConflictDoUpdate({ target: [memberInvites.guildId, memberInvites.userId], set: { inviterId, code, type, joinedAt: Date.now(), leftAt: null } })
    .run();

  const info = await inviterInfo(kami, member.guild, inviterId, type, code);
  const how = type === "vanity" ? "via l'URL personnalisée" : inviterId ? `invité par <@${inviterId}> (code \`${code}\`)` : "invitation inconnue";
  await kami.logger.log({
    guildId: member.guild.id,
    category: "invites",
    event: "join_invite",
    summary: `${member.user.tag} a rejoint ${how}${type === "fake" ? ` — ${icon("warn")} compte récent (faux)` : ""}`,
    actorId: inviterId,
    targetId: member.id,
    data: { code, type },
  });

  if (settings.enabled && !member.user.bot) {
    const channel = sendableChannel(member.guild, settings.channelId);
    if (channel) {
      const content = renderTemplate(settings.joinMessage, templateVars(member, info)).slice(0, 2000);
      const view = communityCard(kami, member.guild.id, {
        accent: type === "fake" ? "warn" : "community",
        description: `${icon(type === "fake" ? "warn" : "userPlus")} ${content}`,
        thumbnail: member.user.displayAvatarURL({ size: 128 }),
      });
      await channel.send(v2Message([view], undefined, [member.id])).catch(() => {});
    }
  }
  if (type === "normal") await rewardInviter(kami, member.guild, inviterId);
  return info;
}

export async function handleInviteLeave(kami: Kami, member: GuildMember | PartialGuildMember): Promise<InviterInfo | null> {
  const row = kami.db.select().from(memberInvites).where(and(eq(memberInvites.guildId, member.guild.id), eq(memberInvites.userId, member.id))).get();
  if (!row) return null;
  kami.db.update(memberInvites).set({ leftAt: Date.now() }).where(and(eq(memberInvites.guildId, member.guild.id), eq(memberInvites.userId, member.id))).run();
  const info = await inviterInfo(kami, member.guild, row.inviterId, row.type, row.code);
  const settings = kami.settings.section(member.guild.id, "invites");
  if (settings.enabled && member.user && !member.user.bot) {
    const channel = sendableChannel(member.guild, settings.channelId);
    if (channel && member.user) {
      const content = renderTemplate(settings.leaveMessage, templateVars(member as GuildMember, info)).slice(0, 2000);
      const view = communityCard(kami, member.guild.id, {
        accent: "neutral",
        description: `${icon("userMinus")} ${content}`,
        thumbnail: member.user.displayAvatarURL({ size: 128 }),
      });
      await channel.send(v2Message([view])).catch(() => {});
    }
  }
  if (row.type === "normal") await rewardInviter(kami, member.guild, row.inviterId);
  return info;
}

export function inviteCommand(): Command {
  return {
    name: "invite",
    aliases: ["invites-info"],
    description: "Nombre d'invitations d'un membre",
    category: "communaute",
    level: PermLevel.Public,
    slash: { group: "community" },
    options: [{ name: "membre", description: "Membre (toi par défaut)", type: "user" }],
    async run(ctx) {
      const user = ctx.userArg("membre") ?? ctx.user;
      const c = inviteCounts(ctx.kami, ctx.guild.id, user.id);
      const joined = ctx.kami.db.select().from(memberInvites).where(and(eq(memberInvites.guildId, ctx.guild.id), eq(memberInvites.userId, user.id))).get();
      const total = inviteTotal(c);
      const by = joined ? (joined.type === "vanity" ? "l'URL personnalisée" : joined.inviterId ? `<@${joined.inviterId}>` : "une invitation inconnue") : null;
      return ctx.cards({
        icon: "userPlus",
        eyebrow: "Invitations",
        title: user.displayName,
        description: `## ${total.toLocaleString("fr-FR")}\n-# invitation${Math.abs(total) > 1 ? "s" : ""} valide${Math.abs(total) > 1 ? "s" : ""}`,
        thumbnail: user.displayAvatarURL({ size: 256 }),
        body: [
          [
            `${icon("ok")} **${c.normal}** arrivée${c.normal > 1 ? "s" : ""}`,
            `${icon("leave")} **${c.left}** départ${c.left > 1 ? "s" : ""}`,
            `${icon("warn")} **${c.fake}** faux compte${c.fake > 1 ? "s" : ""}`,
            `${icon("gift")} **${c.bonus}** bonus`,
          ].join(" · "),
          ...(by && joined ? [`-# Invité par ${by} · ${ts(joined.joinedAt, "R")}`] : []),
        ],
      });
    },
  };
}

function adjustBonus(kami: Kami, guildId: string, userId: string, delta: number | null): number {
  const current = kami.db.select().from(inviteBonus).where(and(eq(inviteBonus.guildId, guildId), eq(inviteBonus.userId, userId))).get()?.bonus ?? 0;
  const next = delta === null ? 0 : current + delta;
  kami.db
    .insert(inviteBonus)
    .values({ guildId, userId, bonus: next })
    .onConflictDoUpdate({ target: [inviteBonus.guildId, inviteBonus.userId], set: { bonus: next } })
    .run();
  return next;
}

export function invitesCommand(): Command {
  const memberOpt = { name: "membre", description: "Membre", type: "user" as const, required: true };
  const countOpt = { name: "nombre", description: "Nombre d'invitations", type: "integer" as const, required: true, min: 1, max: 100000 };
  const after = async (ctx: Parameters<NonNullable<Command["run"]>>[0], userId: string, label: string) => {
    await rewardInviter(ctx.kami, ctx.guild, userId);
    return ctx.success(`${label} <@${userId}> a maintenant **${inviteTotalOf(ctx.kami, ctx.guild.id, userId)}** invitation(s).`);
  };
  return {
    name: "invites",
    description: "Ajoute ou retire des invitations bonus à un membre",
    category: "communaute",
    level: PermLevel.Owner,
    slash: { group: "community" },
    subcommands: [
      {
        name: "add",
        description: "Ajoute des invitations bonus",
        options: [memberOpt, countOpt],
        async run(ctx) {
          const user = ctx.userArg("membre")!;
          adjustBonus(ctx.kami, ctx.guild.id, user.id, ctx.number("nombre")!);
          return after(ctx, user.id, `+${ctx.number("nombre")} :`);
        },
      },
      {
        name: "remove",
        description: "Retire des invitations bonus",
        options: [memberOpt, countOpt],
        async run(ctx) {
          const user = ctx.userArg("membre")!;
          adjustBonus(ctx.kami, ctx.guild.id, user.id, -ctx.number("nombre")!);
          return after(ctx, user.id, `-${ctx.number("nombre")} :`);
        },
      },
      {
        name: "reset",
        description: "Remet les invitations bonus à zéro",
        options: [memberOpt],
        async run(ctx) {
          const user = ctx.userArg("membre")!;
          adjustBonus(ctx.kami, ctx.guild.id, user.id, null);
          return after(ctx, user.id, "Bonus remis à zéro :");
        },
      },
    ],
  };
}

export function rewardCommand(): Command {
  return {
    name: "reward",
    aliases: ["rewards"],
    description: "Rôles récompenses selon le niveau ou le nombre d'invitations",
    category: "communaute",
    level: PermLevel.Owner,
    slash: { group: "community" },
    options: [
      { name: "type", description: "Type de récompense", type: "string", required: true, choices: [{ name: "invite", value: "invite" }, { name: "level", value: "level" }] },
      {
        name: "action",
        description: "Action",
        type: "string",
        required: true,
        choices: [
          { name: "add", value: "add" },
          { name: "remove", value: "remove" },
          { name: "list", value: "list" },
          { name: "clear", value: "clear" },
        ],
      },
      { name: "seuil", description: "Niveau ou nombre d'invitations requis", type: "integer", min: 0, max: 100000 },
      { name: "role", description: "Rôle attribué", type: "role" },
    ],
    async run(ctx) {
      const type = ctx.string("type") as "invite" | "level";
      const action = ctx.string("action");
      const label = type === "level" ? "niveau" : "invitations";
      const where = and(eq(rewards.guildId, ctx.guild.id), eq(rewards.type, type));
      if (action === "list") {
        const rows = ctx.kami.db.select().from(rewards).where(where).all().sort((a, b) => a.threshold - b.threshold);
        return ctx.cards({
          icon: "gift",
          eyebrow: "Récompenses",
          title: type === "level" ? "Rôles de niveau" : "Rôles d'invitations",
          body: [
            rows.map((r) => `${icon(type === "level" ? "trophy" : "userPlus")} **${r.threshold}** ${label} → <@&${r.roleId}>`).join("\n") ||
              `${icon("info")} Aucune récompense. \`${ctx.prefix}reward ${type} add <seuil> @rôle\``,
          ],
        });
      }
      if (action === "clear") {
        const n = ctx.kami.db.delete(rewards).where(where).run().changes;
        return ctx.success(`${n} récompense(s) supprimée(s).`);
      }
      const role = ctx.role("role");
      const threshold = ctx.number("seuil");
      if (action === "add") {
        if (threshold === null || !role) return ctx.error(`Utilisation : \`${ctx.prefix}reward ${type} add <seuil> <@rôle>\``);
        const err = assignableRoleError(ctx.guild, role);
        if (err) return ctx.error(err);
        const exists = ctx.kami.db.select().from(rewards).where(and(where, eq(rewards.roleId, role.id), eq(rewards.threshold, threshold))).get();
        if (exists) return ctx.error("Cette récompense existe déjà.");
        ctx.kami.db.insert(rewards).values({ guildId: ctx.guild.id, type, threshold, roleId: role.id }).run();
        return ctx.success(`${role} sera donné à partir de **${threshold}** ${label}.`);
      }
      if (!role && threshold === null) return ctx.error("Précise le rôle ou le seuil à retirer.");
      const conds = [where];
      if (role) conds.push(eq(rewards.roleId, role.id));
      if (threshold !== null) conds.push(eq(rewards.threshold, threshold));
      const n = ctx.kami.db.delete(rewards).where(and(...conds)).run().changes;
      return n ? ctx.success(`${n} récompense(s) retirée(s).`) : ctx.error("Aucune récompense correspondante.");
    },
  };
}
