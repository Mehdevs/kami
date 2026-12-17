import { rewards } from "@kami/core/db";
import {
  type AttachmentBuilder,
  type ContainerBuilder,
  type Guild,
  type GuildMember,
  type Message,
  MessageFlags,
  PermissionFlagsBits,
  type Role,
} from "discord.js";
import { and, eq } from "drizzle-orm";
import type { Kami } from "../../framework/kami";
import { hasDangerous } from "../../framework/util";
import { icon } from "../../ui/icons";
import { card, type CardOptions, note, type NoteKind, type TopLevel, toV2 } from "../../ui/v2";
import { rewardPlan } from "./logic";

export interface InviterInfo {
  inviterId: string | null;
  inviterTag: string | null;
  invites: number | null;
  code: string | null;
  type: string;
}

export function templateVars(member: GuildMember, inviter?: InviterInfo | null): Record<string, string | number> {
  return {
    user: member.user.username,
    "user.mention": `<@${member.id}>`,
    "user.tag": member.user.tag,
    "user.id": member.id,
    "user.name": member.displayName,
    server: member.guild.name,
    memberCount: member.guild.memberCount,
    inviter: inviter?.inviterTag ?? (inviter?.type === "vanity" ? "l'URL personnalisée" : "inconnu"),
    "inviter.mention": inviter?.inviterId ? `<@${inviter.inviterId}>` : inviter?.type === "vanity" ? "l'URL personnalisée" : "inconnu",
    "inviter.tag": inviter?.inviterTag ?? (inviter?.type === "vanity" ? "URL personnalisée" : "inconnu"),
    "inviter.id": inviter?.inviterId ?? "",
    invites: inviter?.invites ?? 0,
  };
}

/** Rôle que le bot peut attribuer sans risque : pas @everyone, pas géré, sous son rôle le plus haut, sans permission dangereuse. */
export function assignableRoleError(guild: Guild, role: Role, allowDangerous = false): string | null {
  const me = guild.members.me;
  if (!me?.permissions.has(PermissionFlagsBits.ManageRoles)) return "Je n'ai pas la permission **Gérer les rôles**.";
  if (role.id === guild.id) return "Impossible d'utiliser @everyone.";
  if (role.managed) return `${role} est géré par une intégration.`;
  if (role.comparePositionTo(me.roles.highest) >= 0) return `${role} est au-dessus de mon rôle le plus haut.`;
  if (!allowDangerous && hasDangerous(role.permissions)) return `${role} possède des permissions dangereuses.`;
  return null;
}

export function canAssign(role: Role): boolean {
  return assignableRoleError(role.guild, role, true) === null;
}

export async function syncRewards(kami: Kami, member: GuildMember, type: "level" | "invite", value: number): Promise<void> {
  const rules = kami.db
    .select()
    .from(rewards)
    .where(and(eq(rewards.guildId, member.guild.id), eq(rewards.type, type)))
    .all();
  if (!rules.length) return;
  const stack = type === "level" ? kami.settings.section(member.guild.id, "levels").stackRewards : true;
  const plan = rewardPlan(rules, value, stack);
  const toAdd = plan.keep.map((id) => member.guild.roles.cache.get(id)).filter((r): r is Role => !!r && canAssign(r) && !member.roles.cache.has(r.id));
  const toRemove = plan.remove.map((id) => member.guild.roles.cache.get(id)).filter((r): r is Role => !!r && canAssign(r) && member.roles.cache.has(r.id));
  if (toAdd.length) await member.roles.add(toAdd, `Récompense ${type === "level" ? "de niveau" : "d'invitations"}`).catch(() => {});
  if (toRemove.length) await member.roles.remove(toRemove, `Récompense ${type === "level" ? "de niveau" : "d'invitations"} non méritée`).catch(() => {});
}

export function sendableChannel(guild: Guild, channelId: string | null | undefined) {
  if (!channelId) return null;
  const channel = guild.channels.cache.get(channelId);
  if (!channel?.isTextBased() || !("send" in channel)) return null;
  const me = guild.members.me;
  if (me && !channel.permissionsFor(me)?.has([PermissionFlagsBits.SendMessages, PermissionFlagsBits.ViewChannel])) return null;
  return channel;
}

export function onOff(value: boolean): string {
  return value ? `${icon("ok")} activé` : `${icon("no")} désactivé`;
}

/** Carte V2 du module communauté, avec le pied de page du serveur. */
export function communityCard(kami: Kami, guildId: string, o: CardOptions): ContainerBuilder {
  return card({ accent: "community", footer: kami.settings.section(guildId, "general").footer, ...o });
}

/** Message V2 prêt à envoyer (send/edit/update), sans mention par défaut. */
export function v2Message(parts: (ContainerBuilder | TopLevel)[], files?: AttachmentBuilder[], users: string[] = []) {
  return { ...toV2({ components: parts, files }), allowedMentions: { users, parse: [] as never[] } };
}

/** Un message publié avant le passage en V2 doit aussi perdre son texte et ses embeds lors de la modification. */
export function upgradePayload<T extends object>(message: Message, payload: T): T | (T & { content: null; embeds: [] }) {
  return message.flags.has(MessageFlags.IsComponentsV2) ? payload : { ...payload, content: null, embeds: [] };
}

/** Réponse éphémère V2 pour une interaction de composant. */
export function ephemeralNote(kind: NoteKind, text: string) {
  return { components: [note(kind, text)], flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral, allowedMentions: { parse: [] as never[] } };
}

export function chan(id: string | null | undefined): string {
  return id ? `<#${id}>` : "*non défini*";
}

export function roleMention(id: string | null | undefined): string {
  return id ? `<@&${id}>` : "*non défini*";
}
