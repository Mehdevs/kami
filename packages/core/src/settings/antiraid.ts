import { z } from "zod";
import type { FieldDescriptor, SectionDescriptor } from "./types";

export const PUNISHMENTS = ["derank", "kick", "ban"] as const;
export type Punishment = (typeof PUNISHMENTS)[number];

interface ModuleMeta {
  label: string;
  help: string;
  limit?: number;
  windowSec?: number;
  enabledOn: boolean;
}

export const ANTIRAID_MODULES = {
  antiban: { label: "Anti-ban", help: "Bans en masse par un membre.", limit: 3, windowSec: 10, enabledOn: true },
  antikick: { label: "Anti-kick", help: "Expulsions en masse par un membre.", limit: 3, windowSec: 10, enabledOn: true },
  antibot: { label: "Anti-bot", help: "Ajout d'un bot par un membre non autorisé (le bot est expulsé).", enabledOn: true },
  antichannelCreate: { label: "Anti-création de salon", help: "Création de salons par un membre non autorisé.", limit: 2, windowSec: 10, enabledOn: true },
  antichannelDelete: { label: "Anti-suppression de salon", help: "Suppression de salons (restauration automatique possible).", limit: 1, windowSec: 10, enabledOn: true },
  antichannelUpdate: { label: "Anti-modification de salon", help: "Modification de salons ou de leurs permissions.", limit: 3, windowSec: 10, enabledOn: false },
  antiroleCreate: { label: "Anti-création de rôle", help: "Création de rôles par un membre non autorisé.", limit: 2, windowSec: 10, enabledOn: true },
  antiroleDelete: { label: "Anti-suppression de rôle", help: "Suppression de rôles (restauration automatique possible).", limit: 1, windowSec: 10, enabledOn: true },
  antiroleUpdate: { label: "Anti-modification de rôle", help: "Modification de rôles, notamment ajout de permissions dangereuses.", limit: 2, windowSec: 10, enabledOn: true },
  antiroleAdd: { label: "Anti-attribution de rôle dangereux", help: "Attribution d'un rôle avec permissions dangereuses (admin, ban, gestion…).", enabledOn: true },
  antiupdate: { label: "Anti-modification du serveur", help: "Changement du nom, de l'icône, de l'URL personnalisée…", enabledOn: true },
  antiwebhook: { label: "Anti-webhook", help: "Création de webhooks par un membre non autorisé.", limit: 1, windowSec: 10, enabledOn: true },
  antieveryone: { label: "Anti-everyone", help: "Mentions @everyone / @here répétées.", limit: 2, windowSec: 60, enabledOn: true },
  pingraid: { label: "Anti-pingraid", help: "Message mentionnant un grand nombre de membres.", limit: 6, enabledOn: true },
  antilink: { label: "Anti-lien", help: "Liens ou invitations Discord postés par des membres non autorisés.", limit: 1, windowSec: 10, enabledOn: false },
  antispam: { label: "Anti-spam", help: "Messages envoyés trop rapidement.", limit: 6, windowSec: 5, enabledOn: true },
  antijoin: { label: "Anti-massjoin", help: "Arrivées massives : active automatiquement le mode raid.", limit: 8, windowSec: 10, enabledOn: true },
  antideco: { label: "Anti-déco", help: "Déconnexions vocales en masse par un membre.", limit: 3, windowSec: 10, enabledOn: false },
} as const satisfies Record<string, ModuleMeta>;

export type AntiraidModuleId = keyof typeof ANTIRAID_MODULES;
export const ANTIRAID_MODULE_IDS = Object.keys(ANTIRAID_MODULES) as AntiraidModuleId[];

const punishmentChoice = z.enum(["default", ...PUNISHMENTS]).default("default");

function moduleSchema(meta: ModuleMeta) {
  return z
    .object({
      enabled: z.boolean().default(false),
      punishment: punishmentChoice,
      bypassWhitelist: z.boolean().default(true),
      limit: z.number().int().min(1).max(1000).default(meta.limit ?? 1),
      windowSec: z.number().int().min(1).max(3600).default(meta.windowSec ?? 10),
    })
    .prefault({});
}

const modulesShape = Object.fromEntries(
  ANTIRAID_MODULE_IDS.map((id) => [id, moduleSchema(ANTIRAID_MODULES[id])]),
) as { [K in AntiraidModuleId]: ReturnType<typeof moduleSchema> };

export const antiraidSettings = z.object({
  level: z.enum(["off", "on", "max", "custom"]).default("off"),
  defaultPunishment: z.enum(PUNISHMENTS).default("derank"),
  restoreDeleted: z.boolean().default(true),
  revertChanges: z.boolean().default(true),
  raidmode: z.boolean().default(false),
  raidmodeAction: z.enum(["kick", "ban", "timeout"]).default("kick"),
  raidmodeAutoDisableMin: z.number().int().min(0).max(1440).default(15),
  minAccountAgeHours: z.number().int().min(0).max(8760).default(0),
  minAccountAgeAction: z.enum(["kick", "ban"]).default("kick"),
  antilinkType: z.enum(["all", "invites"]).default("invites"),
  antilinkIgnoredChannels: z.array(z.string()).default([]),
  antilinkAllowedDomains: z.array(z.string()).default([]),
  modules: z.object(modulesShape).prefault({}),
});

export type AntiraidSettings = z.infer<typeof antiraidSettings>;

const moduleFields: FieldDescriptor[] = ANTIRAID_MODULE_IDS.flatMap((id) => {
  const meta: ModuleMeta = ANTIRAID_MODULES[id];
  const fields: FieldDescriptor[] = [
    { path: `modules.${id}.enabled`, label: `${meta.label}`, type: "boolean", help: meta.help },
    {
      path: `modules.${id}.punishment`,
      label: `${meta.label} : sanction`,
      type: "select",
      options: [
        { value: "default", label: "Sanction par défaut" },
        { value: "derank", label: "Derank (retirer tous les rôles)" },
        { value: "kick", label: "Expulsion" },
        { value: "ban", label: "Bannissement" },
      ],
    },
    { path: `modules.${id}.bypassWhitelist`, label: `${meta.label} : la whitelist est ignorée`, type: "boolean" },
  ];
  if (meta.limit !== undefined) fields.push({ path: `modules.${id}.limit`, label: `${meta.label} : seuil`, type: "number", min: 1 });
  if (meta.windowSec !== undefined) fields.push({ path: `modules.${id}.windowSec`, label: `${meta.label} : fenêtre (secondes)`, type: "number", min: 1 });
  return fields;
});

export const antiraidDescriptor: SectionDescriptor = {
  id: "antiraid",
  title: "Anti-raid",
  description: "Protection contre les raids et les nukes. Les owners du bot et la whitelist sont exemptés (selon les réglages de chaque module).",
  group: "sécurité",
  fields: [
    {
      path: "level",
      label: "Niveau de sécurité (secur)",
      type: "select",
      options: [
        { value: "off", label: "Off" },
        { value: "on", label: "On (recommandé)" },
        { value: "max", label: "Max" },
        { value: "custom", label: "Personnalisé" },
      ],
    },
    {
      path: "defaultPunishment",
      label: "Sanction par défaut",
      type: "select",
      options: [
        { value: "derank", label: "Derank" },
        { value: "kick", label: "Expulsion" },
        { value: "ban", label: "Bannissement" },
      ],
    },
    { path: "restoreDeleted", label: "Restaurer automatiquement les salons et rôles supprimés", type: "boolean" },
    { path: "revertChanges", label: "Annuler automatiquement les modifications détectées", type: "boolean" },
    { path: "raidmode", label: "Mode raid actif", type: "boolean", help: "Chaque nouvel arrivant reçoit l'action ci-dessous." },
    {
      path: "raidmodeAction",
      label: "Action du mode raid",
      type: "select",
      options: [
        { value: "kick", label: "Expulser" },
        { value: "ban", label: "Bannir" },
        { value: "timeout", label: "Exclure temporairement" },
      ],
    },
    { path: "raidmodeAutoDisableMin", label: "Désactivation automatique du mode raid (minutes, 0 = jamais)", type: "number", min: 0 },
    { path: "minAccountAgeHours", label: "Âge minimum du compte (heures, 0 = désactivé)", type: "number", min: 0, help: "Équivalent de +createlimit." },
    {
      path: "minAccountAgeAction",
      label: "Action si compte trop récent",
      type: "select",
      options: [
        { value: "kick", label: "Expulser" },
        { value: "ban", label: "Bannir" },
      ],
    },
    {
      path: "antilinkType",
      label: "Anti-lien : type",
      type: "select",
      options: [
        { value: "invites", label: "Invitations Discord uniquement" },
        { value: "all", label: "Tous les liens" },
      ],
    },
    { path: "antilinkIgnoredChannels", label: "Anti-lien : salons ignorés", type: "channels" },
    { path: "antilinkAllowedDomains", label: "Anti-lien : domaines autorisés", type: "strings", placeholder: "github.com" },
    ...moduleFields,
  ],
};

export function applySecurLevel(current: AntiraidSettings, level: "off" | "on" | "max"): AntiraidSettings {
  const modules = { ...current.modules };
  for (const id of ANTIRAID_MODULE_IDS) {
    const meta: ModuleMeta = ANTIRAID_MODULES[id];
    const base = modules[id];
    if (level === "off") modules[id] = { ...base, enabled: false };
    else if (level === "on") modules[id] = { ...base, enabled: meta.enabledOn, punishment: "default", limit: meta.limit ?? base.limit, windowSec: meta.windowSec ?? base.windowSec };
    else modules[id] = { ...base, enabled: true, punishment: "ban", limit: 1, windowSec: Math.max(meta.windowSec ?? 10, 10) };
  }
  if (level === "max") {
    modules.antispam = { ...modules.antispam, limit: 5 };
    modules.antijoin = { ...modules.antijoin, limit: 5 };
    modules.pingraid = { ...modules.pingraid, limit: 4 };
    modules.antieveryone = { ...modules.antieveryone, limit: 1 };
  }
  return {
    ...current,
    level,
    defaultPunishment: level === "max" ? "ban" : current.defaultPunishment,
    minAccountAgeHours: level === "max" ? Math.max(current.minAccountAgeHours, 72) : current.minAccountAgeHours,
    modules,
  };
}
