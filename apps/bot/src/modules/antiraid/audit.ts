import type { AntiraidModuleId } from "@kami/core/settings";
import { AuditLogEvent, type Guild, type GuildAuditLogsEntry, OverwriteType } from "discord.js";
import type { Kami } from "../../framework/kami";
import { errorMessage, hasDangerous } from "../../framework/util";
import { conf, isExempt, moduleConf, punish, reachThreshold, report } from "./common";
import { revertChannelUpdate, revertGuildUpdate, revertOverwrite, revertRoleUpdate } from "./revert";
import { restoreChannel, restoreRole } from "./snapshots";

type RevertKind = "restore" | "revert" | "always";

interface Detection {
  module: AntiraidModuleId;
  action: string;
  targetId?: string | null;
  count?: number;
  ref?: string;
  revert?: () => Promise<string | null>;
  revertKind?: RevertKind;
  /** Exécuté uniquement quand le seuil est atteint (ex : débannir les victimes d'un massban). */
  onThreshold?: (refs: string[]) => Promise<string | null>;
}

const REASON = "Anti-raid Fucord : action non autorisée annulée";

async function detect(kami: Kami, guild: Guild, executorId: string, d: Detection): Promise<void> {
  if (!moduleConf(kami, guild.id, d.module).enabled) return;
  if (isExempt(kami, guild, executorId, d.module)) return;
  const s = conf(kami, guild.id);
  const m = s.modules[d.module];
  const t = reachThreshold(kami, guild.id, d.module, executorId, d.count ?? 1, d.ref);
  const punishment = t.reached ? await punish(kami, guild, executorId, d.module, d.action) : `Aucune (${t.count}/${m.limit} en ${m.windowSec} s)`;

  const restored: string[] = [];
  const allowed = d.revertKind === "always" || (d.revertKind === "restore" && s.restoreDeleted) || (d.revertKind === "revert" && s.revertChanges);
  if (d.revert && allowed) {
    try {
      const r = await d.revert();
      if (r) restored.push(r);
    } catch (err) {
      restored.push(`Échec : ${errorMessage(err).slice(0, 200)}`);
    }
  }
  if (t.reached && d.onThreshold && s.revertChanges) {
    try {
      const r = await d.onThreshold(t.refs);
      if (r) restored.push(r);
    } catch (err) {
      restored.push(`Échec : ${errorMessage(err).slice(0, 200)}`);
    }
  }
  await report(kami, { guild, module: d.module, executorId, targetId: d.targetId ?? null, action: d.action, punishment, restored: restored.join("\n") || null });
}

function overwriteTarget(guild: Guild, entry: GuildAuditLogsEntry): { id: string; type: number } | null {
  const extra = entry.extra as { id?: string; type?: string | number } | null;
  if (!extra?.id) return null;
  const type = extra.type !== undefined ? Number(extra.type) : guild.roles.cache.has(extra.id) ? OverwriteType.Role : OverwriteType.Member;
  return { id: extra.id, type };
}

export async function onAuditEntry(kami: Kami, entry: GuildAuditLogsEntry, guild: Guild): Promise<void> {
  const executorId = entry.executorId;
  if (!executorId || executorId === kami.client.user?.id) return;
  const targetId = entry.targetId;
  const changes = entry.changes;

  switch (entry.action) {
    case AuditLogEvent.MemberBanAdd:
      return detect(kami, guild, executorId, {
        module: "antiban",
        action: `Bannissement de <@${targetId}>`,
        targetId,
        ref: targetId ?? undefined,
        onThreshold: async (refs) => {
          let n = 0;
          for (const id of refs) if (await guild.bans.remove(id, REASON).then(() => true).catch(() => false)) n++;
          return n ? `${n} membre(s) débanni(s).` : null;
        },
      });
    case AuditLogEvent.MemberKick:
      return detect(kami, guild, executorId, { module: "antikick", action: `Expulsion de <@${targetId}>`, targetId });
    case AuditLogEvent.MemberPrune: {
      const removed = (entry.extra as { removed?: number } | null)?.removed ?? 0;
      return detect(kami, guild, executorId, { module: "antikick", action: `Prune : ${removed} membre(s) expulsé(s)`, count: moduleConf(kami, guild.id, "antikick").limit });
    }
    case AuditLogEvent.BotAdd:
      return detect(kami, guild, executorId, {
        module: "antibot",
        action: `Ajout du bot <@${targetId}>`,
        targetId,
        revertKind: "always",
        revert: async () => {
          const bot = targetId ? await guild.members.fetch(targetId).catch(() => null) : null;
          if (!bot) return null;
          await bot.kick(REASON);
          return `Bot **${bot.user.tag}** expulsé.`;
        },
      });
    case AuditLogEvent.ChannelCreate:
      return detect(kami, guild, executorId, {
        module: "antichannelCreate",
        action: `Création du salon <#${targetId}>`,
        targetId,
        revertKind: "revert",
        revert: async () => {
          const ch = targetId ? guild.channels.cache.get(targetId) : null;
          if (!ch) return null;
          await ch.delete(REASON);
          return `Salon **#${ch.name}** supprimé.`;
        },
      });
    case AuditLogEvent.ChannelDelete: {
      const name = changes.find((c) => c.key === "name")?.old;
      return detect(kami, guild, executorId, {
        module: "antichannelDelete",
        action: `Suppression du salon **#${String(name ?? targetId)}**`,
        targetId,
        revertKind: "restore",
        revert: async () => {
          await new Promise((r) => setTimeout(r, 1500));
          return targetId ? restoreChannel(kami, guild, targetId, REASON) : null;
        },
      });
    }
    case AuditLogEvent.ChannelUpdate:
      return detect(kami, guild, executorId, {
        module: "antichannelUpdate",
        action: `Modification du salon <#${targetId}> (${changes.map((c) => c.key).join(", ")})`,
        targetId,
        revertKind: "revert",
        revert: () => (targetId ? revertChannelUpdate(kami, guild, targetId, changes, REASON) : Promise.resolve(null)),
      });
    case AuditLogEvent.ChannelOverwriteCreate:
    case AuditLogEvent.ChannelOverwriteUpdate:
    case AuditLogEvent.ChannelOverwriteDelete: {
      const target = overwriteTarget(guild, entry);
      const kind = entry.action === AuditLogEvent.ChannelOverwriteCreate ? "create" : entry.action === AuditLogEvent.ChannelOverwriteUpdate ? "update" : "delete";
      return detect(kami, guild, executorId, {
        module: "antichannelUpdate",
        action: `Permissions modifiées sur <#${targetId}> (${kind}${target ? ` pour \`${target.id}\`` : ""})`,
        targetId,
        revertKind: "revert",
        revert: () => (targetId && target ? revertOverwrite(kami, guild, targetId, kind, target.id, target.type, changes, REASON) : Promise.resolve(null)),
      });
    }
    case AuditLogEvent.RoleCreate:
      return detect(kami, guild, executorId, {
        module: "antiroleCreate",
        action: `Création du rôle <@&${targetId}>`,
        targetId,
        revertKind: "revert",
        revert: async () => {
          const role = targetId ? guild.roles.cache.get(targetId) : null;
          if (!role || role.managed) return null;
          await role.delete(REASON);
          return `Rôle **${role.name}** supprimé.`;
        },
      });
    case AuditLogEvent.RoleDelete: {
      const name = changes.find((c) => c.key === "name")?.old;
      return detect(kami, guild, executorId, {
        module: "antiroleDelete",
        action: `Suppression du rôle **${String(name ?? targetId)}**`,
        targetId,
        revertKind: "restore",
        revert: () => (targetId ? restoreRole(kami, guild, targetId, REASON) : Promise.resolve(null)),
      });
    }
    case AuditLogEvent.RoleUpdate:
      return detect(kami, guild, executorId, {
        module: "antiroleUpdate",
        action: `Modification du rôle <@&${targetId}> (${changes.map((c) => c.key).join(", ")})`,
        targetId,
        revertKind: "revert",
        revert: () => (targetId ? revertRoleUpdate(kami, guild, targetId, changes, REASON) : Promise.resolve(null)),
      });
    case AuditLogEvent.MemberRoleUpdate: {
      const added = (changes.find((c) => c.key === "$add")?.new as { id: string }[] | undefined) ?? [];
      const dangerous = added.map((r) => guild.roles.cache.get(r.id)).filter((r) => r && !r.managed && hasDangerous(r.permissions));
      if (!dangerous.length || !targetId) return;
      return detect(kami, guild, executorId, {
        module: "antiroleAdd",
        action: `Attribution de rôle(s) dangereux à <@${targetId}> : ${dangerous.map((r) => r!.name).join(", ")}`,
        targetId,
        revertKind: "always",
        revert: async () => {
          const member = await guild.members.fetch(targetId).catch(() => null);
          if (!member) return null;
          await member.roles.remove(dangerous.map((r) => r!.id), REASON);
          return `Rôle(s) retiré(s) à **${member.user.tag}**.`;
        },
      });
    }
    case AuditLogEvent.GuildUpdate:
      return detect(kami, guild, executorId, {
        module: "antiupdate",
        action: `Modification du serveur (${changes.map((c) => c.key).join(", ")})`,
        revertKind: "revert",
        revert: () => revertGuildUpdate(guild, changes, REASON),
      });
    case AuditLogEvent.WebhookCreate:
      return detect(kami, guild, executorId, {
        module: "antiwebhook",
        action: `Création d'un webhook (\`${targetId}\`)`,
        targetId,
        revertKind: "revert",
        revert: async () => {
          const hooks = await guild.fetchWebhooks();
          const hook = targetId ? hooks.get(targetId) : undefined;
          if (!hook) return null;
          await hook.delete(REASON);
          return `Webhook **${hook.name}** supprimé.`;
        },
      });
    case AuditLogEvent.MemberDisconnect: {
      const count = (entry.extra as { count?: number } | null)?.count ?? 1;
      return detect(kami, guild, executorId, { module: "antideco", action: `${count} déconnexion(s) vocale(s)`, count });
    }
  }
}
