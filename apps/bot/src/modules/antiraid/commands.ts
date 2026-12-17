import { formatDuration, parseDuration, PermLevel } from "@kami/core";
import {
  ANTIRAID_MODULE_IDS,
  ANTIRAID_MODULES,
  type AntiraidModuleId,
  type AntiraidSettings,
  applySecurLevel,
} from "@kami/core/settings";
import { ChannelType } from "discord.js";
import type { CommandContext } from "../../framework/context";
import type { Kami } from "../../framework/kami";
import type { Command, CommandOption } from "../../framework/types";
import { conf } from "./common";
import { setRaidmode } from "./joins";
import { type LimitArg, parseLimitArg } from "./logic";

const VALUE_HELP = "on, off, N ou N/durée (ex : 3/10s)";
const PUNISH_LABEL = { default: "par défaut", derank: "derank", kick: "expulsion", ban: "ban" } as const;

function moduleLine(s: AntiraidSettings, id: AntiraidModuleId): string {
  const meta: { label: string; windowSec?: number; limit?: number } = ANTIRAID_MODULES[id];
  const m = s.modules[id];
  const p = m.punishment === "default" ? `${PUNISH_LABEL[s.defaultPunishment]} (défaut)` : PUNISH_LABEL[m.punishment];
  const threshold = meta.windowSec !== undefined ? ` • ${m.limit}/${m.windowSec}s` : meta.limit !== undefined ? ` • seuil ${m.limit}` : "";
  return `${m.enabled ? "✅" : "❌"} **${meta.label}**${threshold} • ${p}${m.bypassWhitelist ? "" : " • wl non exemptée"}`;
}

export function statusEmbed(kami: Kami, guildId: string) {
  const s = conf(kami, guildId);
  const logs = kami.settings.section(guildId, "logs");
  return kami.embeds
    .base(guildId)
    .setTitle("🚨 Anti-raid")
    .setDescription(ANTIRAID_MODULE_IDS.map((id) => moduleLine(s, id)).join("\n"))
    .addFields(
      { name: "Niveau (secur)", value: s.level, inline: true },
      { name: "Sanction par défaut", value: PUNISH_LABEL[s.defaultPunishment], inline: true },
      { name: "Mode raid", value: s.raidmode ? `🔴 actif (${s.raidmodeAction})` : "🟢 inactif", inline: true },
      { name: "Âge minimum des comptes", value: s.minAccountAgeHours ? `${s.minAccountAgeHours} h (${s.minAccountAgeAction})` : "désactivé", inline: true },
      { name: "Restauration", value: `${s.restoreDeleted ? "✅" : "❌"} suppressions • ${s.revertChanges ? "✅" : "❌"} modifications`, inline: true },
      { name: "Raidlog", value: logs.channels.raid ? `<#${logs.channels.raid}>` : "non défini", inline: true },
      { name: "Anti-lien", value: `${s.antilinkType === "all" ? "tous les liens" : "invitations"} • ${s.antilinkIgnoredChannels.length} salon(s) ignoré(s)`, inline: true },
    );
}

function patchModules(kami: Kami, guildId: string, ids: AntiraidModuleId[], arg: LimitArg): void {
  const modules: Record<string, Partial<AntiraidSettings["modules"][AntiraidModuleId]>> = {};
  for (const id of ids) {
    const patch: Partial<AntiraidSettings["modules"][AntiraidModuleId]> = { enabled: arg.enabled };
    if (arg.limit !== undefined) patch.limit = arg.limit;
    if (arg.windowSec !== undefined) patch.windowSec = arg.windowSec;
    modules[id] = patch;
  }
  kami.settings.patch(guildId, "antiraid", { level: "custom", modules });
}

async function applyValue(ctx: CommandContext, ids: AntiraidModuleId[], raw: string | null) {
  const s = conf(ctx.kami, ctx.guild.id);
  if (!raw) return ctx.reply({ embeds: [ctx.embed().setTitle("🚨 Anti-raid").setDescription(ids.map((id) => moduleLine(s, id)).join("\n"))] });
  const arg = parseLimitArg(raw);
  if (!arg) return ctx.error(`Valeur invalide : \`${raw}\`. Attendu : ${VALUE_HELP}.`);
  patchModules(ctx.kami, ctx.guild.id, ids, arg);
  const next = conf(ctx.kami, ctx.guild.id);
  return ctx.success(ids.map((id) => moduleLine(next, id)).join("\n"));
}

const valueOption: CommandOption = { name: "valeur", description: VALUE_HELP, type: "string" };

function simpleModule(name: string, id: AntiraidModuleId, aliases?: string[]): Command {
  return {
    name,
    aliases,
    description: `${ANTIRAID_MODULES[id].label} : ${ANTIRAID_MODULES[id].help}`,
    category: "antiraid",
    level: PermLevel.BotOwner,
    slash: { group: "antiraid" },
    options: [valueOption],
    run: (ctx) => applyValue(ctx, [id], ctx.string("valeur")),
  };
}

function multiModule(name: string, description: string, targets: Record<string, AntiraidModuleId[]>): Command {
  const all = [...new Set(Object.values(targets).flat())];
  return {
    name,
    description,
    category: "antiraid",
    level: PermLevel.BotOwner,
    slash: { group: "antiraid" },
    options: [
      { name: "cible", description: "Sous-module (défaut : tous)", type: "string", choices: [...Object.keys(targets).map((k) => ({ name: k, value: k })), { name: "all", value: "all" }] },
      valueOption,
    ],
    run: (ctx) => {
      const cible = ctx.string("cible");
      return applyValue(ctx, cible && cible !== "all" ? targets[cible]! : all, ctx.string("valeur"));
    },
  };
}

const moduleChoices = ANTIRAID_MODULE_IDS.map((id) => ({ name: id, value: id }));

export function antiraidCommands(): Command[] {
  const base = { category: "antiraid" as const, level: PermLevel.BotOwner, slash: { group: "antiraid" } };
  return [
    {
      ...base,
      name: "secur",
      description: "Niveau global de l'anti-raid (off, on, max) ; sans argument : état complet",
      options: [{ name: "niveau", description: "off, on ou max", type: "string", choices: ["off", "on", "max"].map((v) => ({ name: v, value: v })) }],
      run: (ctx) => {
        const level = ctx.string("niveau") as "off" | "on" | "max" | null;
        if (!level) return ctx.reply({ embeds: [statusEmbed(ctx.kami, ctx.guild.id)] });
        ctx.kami.settings.set(ctx.guild.id, "antiraid", applySecurLevel(conf(ctx.kami, ctx.guild.id), level));
        return ctx.reply({ embeds: [statusEmbed(ctx.kami, ctx.guild.id).setTitle(`🚨 Anti-raid : niveau **${level}** appliqué`)] });
      },
    },
    {
      ...base,
      name: "protections",
      aliases: ["arstatus", "antiraid"],
      description: "Tableau de tous les modules anti-raid",
      run: (ctx) => ctx.reply({ embeds: [statusEmbed(ctx.kami, ctx.guild.id)] }),
    },
    {
      ...base,
      name: "raidmode",
      description: "Active ou désactive le mode raid (chaque arrivant est sanctionné)",
      options: [{ name: "etat", description: "on ou off", type: "boolean", required: true }],
      run: (ctx) => {
        const on = ctx.boolean("etat")!;
        setRaidmode(ctx.kami, ctx.guild, on);
        void ctx.kami.logger.log({ guildId: ctx.guild.id, category: "raid", event: on ? "raidmode_on" : "raidmode_off", summary: `Mode raid ${on ? "activé" : "désactivé"} par ${ctx.user}`, actorId: ctx.user.id });
        return ctx.success(`Mode raid **${on ? "activé" : "désactivé"}**.`);
      },
    },
    {
      ...base,
      name: "createlimit",
      description: "Âge minimum des comptes à l'arrivée (ex : 3d, 12h) ou off",
      options: [
        { name: "valeur", description: "Durée (ex : 3d) ou off", type: "string", required: true },
        { name: "action", description: "Sanction", type: "string", choices: [{ name: "kick", value: "kick" }, { name: "ban", value: "ban" }] },
      ],
      run: (ctx) => {
        const raw = ctx.string("valeur")!.toLowerCase();
        const action = ctx.string("action") as "kick" | "ban" | null;
        if (raw === "off" || raw === "0") {
          ctx.kami.settings.patch(ctx.guild.id, "antiraid", { minAccountAgeHours: 0 });
          return ctx.success("Limite d'âge des comptes désactivée.");
        }
        const ms = parseDuration(raw);
        if (!ms) return ctx.error("Durée invalide (ex : `3d`, `12h`) ou `off`.");
        const hours = Math.min(8760, Math.max(1, Math.ceil(ms / 3_600_000)));
        ctx.kami.settings.patch(ctx.guild.id, "antiraid", { minAccountAgeHours: hours, ...(action ? { minAccountAgeAction: action } : {}) });
        return ctx.success(`Les comptes de moins de **${formatDuration(hours * 3_600_000)}** seront ${conf(ctx.kami, ctx.guild.id).minAccountAgeAction === "ban" ? "bannis" : "expulsés"}.`);
      },
    },
    {
      ...base,
      name: "punition",
      aliases: ["punish"],
      description: "Sanction par défaut, ou d'un module précis",
      options: [
        { name: "module", description: "Module (vide = sanction par défaut)", type: "string", choices: moduleChoices },
        {
          name: "sanction",
          description: "derank, kick, ban (ou default pour un module)",
          type: "string",
          required: true,
          choices: ["derank", "kick", "ban", "default"].map((v) => ({ name: v, value: v })),
        },
      ],
      run: (ctx) => {
        const id = ctx.string("module") as AntiraidModuleId | null;
        const p = ctx.string("sanction") as "derank" | "kick" | "ban" | "default";
        if (!id) {
          if (p === "default") return ctx.error("Choisis derank, kick ou ban pour la sanction par défaut.");
          ctx.kami.settings.patch(ctx.guild.id, "antiraid", { defaultPunishment: p });
          return ctx.success(`Sanction par défaut : **${p}**.`);
        }
        ctx.kami.settings.patch(ctx.guild.id, "antiraid", { level: "custom", modules: { [id]: { punishment: p } } });
        return ctx.success(moduleLine(conf(ctx.kami, ctx.guild.id), id));
      },
    },
    {
      ...base,
      name: "bypass",
      description: "La whitelist est-elle exemptée d'un module ?",
      options: [
        { name: "module", description: "Module", type: "string", required: true, choices: moduleChoices },
        { name: "etat", description: "on = whitelist exemptée", type: "boolean", required: true },
      ],
      run: (ctx) => {
        const id = ctx.string("module") as AntiraidModuleId;
        ctx.kami.settings.patch(ctx.guild.id, "antiraid", { level: "custom", modules: { [id]: { bypassWhitelist: ctx.boolean("etat")! } } });
        return ctx.success(moduleLine(conf(ctx.kami, ctx.guild.id), id));
      },
    },
    {
      ...base,
      name: "raidlog",
      description: "Salon des alertes anti-raid (ou off)",
      options: [
        { name: "salon", description: "Salon", type: "channel", channelTypes: [ChannelType.GuildText] },
        { name: "valeur", description: "off pour désactiver", type: "string", choices: [{ name: "off", value: "off" }] },
      ],
      run: (ctx) => {
        const ch = ctx.channelArg("salon");
        if (!ch && ctx.string("valeur") !== "off") {
          const current = ctx.kami.settings.section(ctx.guild.id, "logs").channels.raid;
          return ctx.info(current ? `Raidlog : <#${current}>` : "Aucun salon de raidlog.");
        }
        ctx.kami.settings.patch(ctx.guild.id, "logs", { channels: { raid: ch?.id ?? null } });
        return ctx.success(ch ? `Les alertes anti-raid seront envoyées dans ${ch}.` : "Raidlog désactivé.");
      },
    },
    simpleModule("antiban", "antiban", ["antimassban"]),
    simpleModule("antibot", "antibot"),
    multiModule("antichannel", "Protection des salons (création, suppression, modification)", {
      create: ["antichannelCreate"],
      delete: ["antichannelDelete"],
      update: ["antichannelUpdate"],
    }),
    simpleModule("antideco", "antideco"),
    simpleModule("antieveryone", "antieveryone"),
    simpleModule("antijoin", "antijoin", ["antimassjoin"]),
    simpleModule("antikick", "antikick"),
    {
      ...base,
      name: "antilink",
      description: "Anti-lien : on/off/N/durée, `type all|invites`, `ignore on|off [#salon]`",
      options: [
        { name: "valeur", description: `${VALUE_HELP}, type ou ignore`, type: "string" },
        { name: "parametre", description: "type : all|invites • ignore : on|off", type: "string" },
        { name: "salon", description: "Salon à ignorer (défaut : salon actuel)", type: "channel" },
      ],
      run: (ctx) => {
        const v = ctx.string("valeur")?.toLowerCase() ?? null;
        const param = ctx.string("parametre")?.toLowerCase() ?? null;
        if (v === "type") {
          if (param !== "all" && param !== "invites") return ctx.error("Utilisation : `antilink type <all|invites>`.");
          ctx.kami.settings.patch(ctx.guild.id, "antiraid", { antilinkType: param });
          return ctx.success(`Anti-lien : ${param === "all" ? "tous les liens" : "invitations Discord uniquement"}.`);
        }
        if (v === "ignore") {
          if (param !== "on" && param !== "off") return ctx.error("Utilisation : `antilink ignore <on|off> [#salon]`.");
          const channelId = ctx.channelArg("salon")?.id ?? ctx.channel.id;
          const current = conf(ctx.kami, ctx.guild.id).antilinkIgnoredChannels.filter((id) => id !== channelId);
          ctx.kami.settings.patch(ctx.guild.id, "antiraid", { antilinkIgnoredChannels: param === "on" ? [...current, channelId] : current });
          return ctx.success(`<#${channelId}> ${param === "on" ? "est ignoré" : "n'est plus ignoré"} par l'anti-lien.`);
        }
        return applyValue(ctx, ["antilink"], v);
      },
    },
    multiModule("antirole", "Protection des rôles (création, suppression, modification, attribution dangereuse)", {
      create: ["antiroleCreate"],
      delete: ["antiroleDelete"],
      update: ["antiroleUpdate"],
      add: ["antiroleAdd"],
    }),
    simpleModule("antiupdate", "antiupdate"),
    simpleModule("antiwebhook", "antiwebhook"),
    simpleModule("pingraid", "pingraid", ["antimassmention"]),
    simpleModule("antispam", "antispam"),
  ];
}
