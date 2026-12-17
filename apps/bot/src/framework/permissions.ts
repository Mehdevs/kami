import { computeLevel, env, PermLevel } from "@kami/core";
import type { Db, RolePerm } from "@kami/core/db";
import { blacklist, blacklistRank, botOwners, permRoles, publicChannels, whitelist } from "@kami/core/db";
import type { Guild, GuildMember } from "discord.js";
import { and, eq } from "drizzle-orm";
import type { EventBus } from "./events";

export class PermissionService {
  private owners = new Set<string>();
  private blacklisted = new Map<string, string | null>();
  private blRank = new Set<string>();
  private wl = new Map<string, Set<string>>();
  private roles = new Map<string, Map<string, RolePerm[]>>();
  private publics = new Map<string, Set<string>>();

  constructor(
    private db: Db,
    private bus: EventBus,
  ) {
    this.reload();
  }

  reload(): void {
    this.owners = new Set(this.db.select().from(botOwners).all().map((r) => r.userId));
    this.blacklisted = new Map(this.db.select().from(blacklist).all().map((r) => [r.userId, r.reason]));
    this.blRank = new Set(this.db.select().from(blacklistRank).all().map((r) => r.userId));
    this.wl = new Map();
    for (const r of this.db.select().from(whitelist).all()) this.setOf(this.wl, r.guildId).add(r.userId);
    this.roles = new Map();
    for (const r of this.db.select().from(permRoles).all()) {
      const g = this.roles.get(r.guildId) ?? new Map<string, RolePerm[]>();
      g.set(r.roleId, [...(g.get(r.roleId) ?? []), r.perm]);
      this.roles.set(r.guildId, g);
    }
    this.publics = new Map();
    for (const r of this.db.select().from(publicChannels).all()) this.setOf(this.publics, r.guildId).add(r.channelId);
    this.bus.emit("perms", "*");
  }

  private setOf(map: Map<string, Set<string>>, key: string): Set<string> {
    let s = map.get(key);
    if (!s) map.set(key, (s = new Set()));
    return s;
  }

  isCreator(userId: string): boolean {
    return env.creatorIds.includes(userId);
  }

  isBotOwner(userId: string): boolean {
    return this.isCreator(userId) || this.owners.has(userId);
  }

  rolePermsOf(member: GuildMember): RolePerm[] {
    const map = this.roles.get(member.guild.id);
    if (!map) return [];
    const perms = new Set<RolePerm>();
    for (const roleId of member.roles.cache.keys()) for (const p of map.get(roleId) ?? []) perms.add(p);
    return [...perms];
  }

  levelOf(member: GuildMember): PermLevel {
    return computeLevel({
      userId: member.id,
      isGuildOwner: member.guild.ownerId === member.id,
      creatorIds: env.creatorIds,
      botOwnerIds: this.owners,
      rolePerms: this.rolePermsOf(member),
    });
  }

  levelOfUser(guild: Guild, userId: string): PermLevel {
    const member = guild.members.cache.get(userId);
    if (member) return this.levelOf(member);
    if (this.isCreator(userId)) return PermLevel.Creator;
    if (guild.ownerId === userId || this.owners.has(userId)) return PermLevel.BotOwner;
    return PermLevel.Public;
  }

  /** Membre de confiance pour l'anti-raid : créateur, owner du bot, propriétaire du serveur, le bot lui-même. */
  isTrusted(guild: Guild, userId: string): boolean {
    return userId === guild.client.user.id || guild.ownerId === userId || this.isBotOwner(userId);
  }

  isWhitelisted(guildId: string, userId: string): boolean {
    return this.wl.get(guildId)?.has(userId) ?? false;
  }

  isBlacklisted(userId: string): boolean {
    return this.blacklisted.has(userId);
  }

  blacklistReason(userId: string): string | null {
    return this.blacklisted.get(userId) ?? null;
  }

  isBlacklistRank(userId: string): boolean {
    return this.blRank.has(userId);
  }

  isPublicChannel(guildId: string, channelId: string): boolean {
    const set = this.publics.get(guildId);
    return !set || set.size === 0 || set.has(channelId);
  }

  ownerIds(): string[] {
    return [...this.owners];
  }

  whitelistOf(guildId: string): string[] {
    return [...(this.wl.get(guildId) ?? [])];
  }

  blacklistEntries(): { userId: string; reason: string | null }[] {
    return [...this.blacklisted].map(([userId, reason]) => ({ userId, reason }));
  }

  blacklistRankIds(): string[] {
    return [...this.blRank];
  }

  permRolesOf(guildId: string): { roleId: string; perm: RolePerm }[] {
    const map = this.roles.get(guildId);
    if (!map) return [];
    return [...map].flatMap(([roleId, perms]) => perms.map((perm) => ({ roleId, perm })));
  }

  publicChannelsOf(guildId: string): string[] {
    return [...(this.publics.get(guildId) ?? [])];
  }

  addOwner(userId: string, addedBy: string): boolean {
    if (this.owners.has(userId)) return false;
    this.db.insert(botOwners).values({ userId, addedBy }).onConflictDoNothing().run();
    this.owners.add(userId);
    return true;
  }

  removeOwner(userId: string): boolean {
    this.db.delete(botOwners).where(eq(botOwners.userId, userId)).run();
    return this.owners.delete(userId);
  }

  clearOwners(): number {
    const n = this.owners.size;
    this.db.delete(botOwners).run();
    this.owners.clear();
    return n;
  }

  addWhitelist(guildId: string, userId: string, addedBy: string): boolean {
    if (this.isWhitelisted(guildId, userId)) return false;
    this.db.insert(whitelist).values({ guildId, userId, addedBy }).onConflictDoNothing().run();
    this.setOf(this.wl, guildId).add(userId);
    return true;
  }

  removeWhitelist(guildId: string, userId: string): boolean {
    this.db.delete(whitelist).where(and(eq(whitelist.guildId, guildId), eq(whitelist.userId, userId))).run();
    return this.wl.get(guildId)?.delete(userId) ?? false;
  }

  clearWhitelist(guildId: string): number {
    const n = this.wl.get(guildId)?.size ?? 0;
    this.db.delete(whitelist).where(eq(whitelist.guildId, guildId)).run();
    this.wl.delete(guildId);
    return n;
  }

  addBlacklist(userId: string, reason: string | null, addedBy: string): boolean {
    const existed = this.blacklisted.has(userId);
    this.db
      .insert(blacklist)
      .values({ userId, reason, addedBy })
      .onConflictDoUpdate({ target: blacklist.userId, set: { reason } })
      .run();
    this.blacklisted.set(userId, reason);
    return !existed;
  }

  removeBlacklist(userId: string): boolean {
    this.db.delete(blacklist).where(eq(blacklist.userId, userId)).run();
    return this.blacklisted.delete(userId);
  }

  clearBlacklist(): string[] {
    const ids = [...this.blacklisted.keys()];
    this.db.delete(blacklist).run();
    this.blacklisted.clear();
    return ids;
  }

  addBlacklistRank(userId: string, addedBy: string): boolean {
    if (this.blRank.has(userId)) return false;
    this.db.insert(blacklistRank).values({ userId, addedBy }).onConflictDoNothing().run();
    this.blRank.add(userId);
    return true;
  }

  removeBlacklistRank(userId: string): boolean {
    this.db.delete(blacklistRank).where(eq(blacklistRank.userId, userId)).run();
    return this.blRank.delete(userId);
  }

  clearBlacklistRank(): number {
    const n = this.blRank.size;
    this.db.delete(blacklistRank).run();
    this.blRank.clear();
    return n;
  }

  setRolePerm(guildId: string, roleId: string, perm: RolePerm): boolean {
    const map = this.roles.get(guildId) ?? new Map<string, RolePerm[]>();
    const current = map.get(roleId) ?? [];
    if (current.includes(perm)) return false;
    this.db.insert(permRoles).values({ guildId, roleId, perm }).onConflictDoNothing().run();
    map.set(roleId, [...current, perm]);
    this.roles.set(guildId, map);
    return true;
  }

  delRolePerm(guildId: string, roleId: string, perm: RolePerm): boolean {
    const map = this.roles.get(guildId);
    const current = map?.get(roleId) ?? [];
    if (!current.includes(perm)) return false;
    this.db.delete(permRoles).where(and(eq(permRoles.guildId, guildId), eq(permRoles.roleId, roleId), eq(permRoles.perm, perm))).run();
    map!.set(roleId, current.filter((p) => p !== perm));
    return true;
  }

  clearRolePerms(guildId: string): number {
    const n = this.permRolesOf(guildId).length;
    this.db.delete(permRoles).where(eq(permRoles.guildId, guildId)).run();
    this.roles.delete(guildId);
    return n;
  }

  addPublicChannel(guildId: string, channelId: string): boolean {
    if (this.publics.get(guildId)?.has(channelId)) return false;
    this.db.insert(publicChannels).values({ guildId, channelId }).onConflictDoNothing().run();
    this.setOf(this.publics, guildId).add(channelId);
    return true;
  }

  removePublicChannel(guildId: string, channelId: string): boolean {
    this.db.delete(publicChannels).where(and(eq(publicChannels.guildId, guildId), eq(publicChannels.channelId, channelId))).run();
    return this.publics.get(guildId)?.delete(channelId) ?? false;
  }

  clearPublicChannels(guildId: string): number {
    const n = this.publics.get(guildId)?.size ?? 0;
    this.db.delete(publicChannels).where(eq(publicChannels.guildId, guildId)).run();
    this.publics.delete(guildId);
    return n;
  }
}
