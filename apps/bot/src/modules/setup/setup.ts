import { applySecurLevel, type GuildSettings, type SectionId } from "@kami/core/settings";
import {
  ChannelType,
  type Guild,
  type GuildBasedChannel,
  type OverwriteResolvable,
  PermissionFlagsBits,
  type Role,
} from "discord.js";
import type { Kami } from "../../framework/kami";
import { channelKind } from "../../framework/util";
import { autoSetup } from "../logs/commands";
import { type ChannelInfo, type ChannelKey, CHANNEL_RULES, detectChannels, detectRoles, type Kind, type RoleKey, ROLE_RULES } from "./detect";

export interface SetupOptions {
  /** Écrase aussi les réglages déjà renseignés. */
  force: boolean;
  /** Crée les salons et rôles manquants (sinon : détection et réglages uniquement). */
  create: boolean;
  actorId: string;
}

export interface Detection {
  channels: Partial<Record<ChannelKey, GuildBasedChannel>>;
  roles: Partial<Record<RoleKey, Role>>;
}

export interface SetupReport {
  detected: string[];
  created: string[];
  configured: string[];
  skipped: string[];
}


export function detect(guild: Guild): Detection {
  const infos: ChannelInfo[] = guild.channels.cache
    .filter((c) => !c.isThread())
    .map((c) => ({ id: c.id, name: c.name, kind: channelKind(c.type) as Kind, parentId: c.parentId }));
  const found = detectChannels(infos);
  const channels: Detection["channels"] = {};
  for (const [key, info] of Object.entries(found)) {
    const ch = guild.channels.cache.get(info.id);
    if (ch) channels[key as ChannelKey] = ch;
  }
  const foundRoles = detectRoles(
    guild.roles.cache.filter((r) => r.id !== guild.id).map((r) => ({ id: r.id, name: r.name, managed: r.managed })),
  );
  const roles: Detection["roles"] = {};
  for (const [key, info] of Object.entries(foundRoles)) {
    const role = guild.roles.cache.get(info.id);
    if (role) roles[key as RoleKey] = role;
  }
  return { channels, roles };
}

function missingPermissions(guild: Guild): string[] {
  const me = guild.members.me;
  const out: string[] = [];
  if (!me?.permissions.has(PermissionFlagsBits.ManageChannels)) out.push("Gérer les salons");
  if (!me?.permissions.has(PermissionFlagsBits.ManageRoles)) out.push("Gérer les rôles");
  return out;
}

function isEmpty(value: unknown): boolean {
  return value === null || value === undefined || (Array.isArray(value) && value.length === 0);
}

class Configurator {
  readonly configured: string[] = [];
  constructor(
    private kami: Kami,
    private guild: Guild,
    private force: boolean,
  ) {}

  fill<K extends SectionId>(section: K, field: keyof GuildSettings[K] & string, value: unknown, label: string): void {
    if (isEmpty(value)) return;
    const current = (this.kami.settings.section(this.guild.id, section) as Record<string, unknown>)[field];
    if (!this.force && !isEmpty(current)) return;
    if (JSON.stringify(current) === JSON.stringify(value)) return;
    this.kami.settings.patch(this.guild.id, section, { [field]: value } as Record<string, unknown>);
    this.configured.push(label);
  }
}

export async function runSetup(kami: Kami, guild: Guild, options: SetupOptions): Promise<SetupReport> {
  const report: SetupReport = { detected: [], created: [], configured: [], skipped: [] };
  const missing = missingPermissions(guild);
  const canCreate = options.create && missing.length === 0;
  if (options.create && missing.length) report.skipped.push(`Créations impossibles, permissions manquantes : ${missing.join(", ")}`);

  const { channels, roles } = detect(guild);
  for (const rule of CHANNEL_RULES) {
    const ch = channels[rule.key];
    if (ch) report.detected.push(`${rule.label} → <#${ch.id}>`);
  }
  for (const rule of ROLE_RULES) {
    const role = roles[rule.key];
    if (role) report.detected.push(`${rule.label} → <@&${role.id}>`);
  }

  if (kami.perms.permRolesOf(guild.id).length === 0) {
    if (roles.owner && kami.perms.setRolePerm(guild.id, roles.owner.id, "owner")) report.configured.push(`Permission bot **owner** → <@&${roles.owner.id}>`);
    if (roles.admin && kami.perms.setRolePerm(guild.id, roles.admin.id, "admin")) report.configured.push(`Permission bot **admin** → <@&${roles.admin.id}>`);
    if (roles.mod && kami.perms.setRolePerm(guild.id, roles.mod.id, "mods")) report.configured.push(`Permission bot **mods** → <@&${roles.mod.id}>`);
  }

  const logChannels = kami.settings.section(guild.id, "logs").channels;
  if (canCreate && (options.force || Object.values(logChannels).every((v) => !v))) {
    const { created, reused } = await autoSetup(kami, guild);
    if (created) report.created.push(`Catégorie « 📜 Logs » : ${created} salon(s) créé(s)`);
    if (reused) report.configured.push(`Logs : ${reused} salon(s) existant(s) réutilisé(s)`);
  }

  const c = new Configurator(kami, guild, options.force);
  const id = (x?: { id: string } | null) => x?.id ?? null;
  c.fill("welcome", "channelId", id(channels.welcome), "Bienvenue : salon (message désactivé par défaut)");
  c.fill("leave", "channelId", id(channels.leave), "Départs : salon (message désactivé par défaut)");
  c.fill("invites", "channelId", id(channels.invites), "Invitations : salon d'annonce");
  c.fill("levels", "announceChannelId", id(channels.levels), "Niveaux : salon d'annonce");
  c.fill("tempvoc", "hubChannelId", id(channels.tempvocHub), "Vocaux temporaires : salon hub");
  c.fill("tempvoc", "categoryId", channels.tempvocHub?.parentId ?? null, "Vocaux temporaires : catégorie");
  report.configured.push(...c.configured);

  const antiraid = kami.settings.section(guild.id, "antiraid");
  if (antiraid.level === "off") {
    kami.settings.set(guild.id, "antiraid", applySecurLevel(antiraid, "on"));
    report.configured.push("Anti-raid : niveau **on** activé");
  }

  await kami.logger.log({
    guildId: guild.id,
    category: "bot",
    event: "setup",
    summary: `Setup Fucord par <@${options.actorId}> : ${report.created.length} création(s), ${report.configured.length} réglage(s)`,
    actorId: /^\d+$/.test(options.actorId) ? options.actorId : null,
    data: { ...report },
  });
  return report;
}

/** Ce que `runSetup` ferait, sans rien modifier. */
export function previewSetup(kami: Kami, guild: Guild): { found: string[]; toCreate: string[]; warnings: string[] } {
  const { channels, roles } = detect(guild);
  const found: string[] = [];
  for (const rule of CHANNEL_RULES) if (channels[rule.key]) found.push(`${rule.label} → <#${channels[rule.key]!.id}>`);
  for (const rule of ROLE_RULES) if (roles[rule.key]) found.push(`${rule.label} → <@&${roles[rule.key]!.id}>`);
  const toCreate: string[] = [];
  if (Object.values(kami.settings.section(guild.id, "logs").channels).every((v) => !v)) toCreate.push("Catégorie privée **📜 Logs** avec un salon par type de log");
  const warnings = missingPermissions(guild).map((p) => `Permission manquante : **${p}**`);
  return { found, toCreate, warnings };
}
