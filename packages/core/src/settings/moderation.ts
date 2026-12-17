import { z } from "zod";
import type { SectionDescriptor } from "./types";

export const warnThreshold = z.object({
  count: z.number().int().min(1).max(100),
  action: z.enum(["timeout", "kick", "ban", "tempban"]),
  duration: z.string().nullable().default(null),
});

export const moderationSettings = z.object({
  dmOnSanction: z.boolean().default(true),
  requireReason: z.boolean().default(false),
  muteMode: z.enum(["timeout", "role"]).default("timeout"),
  muteRoleId: z.string().nullable().default(null),
  warnThresholds: z.array(warnThreshold).default([
    { count: 3, action: "timeout", duration: "1h" },
    { count: 5, action: "kick", duration: null },
    { count: 7, action: "ban", duration: null },
  ]),
  warnExpiryDays: z.number().int().min(0).max(3650).default(0),
  snipeEnabled: z.boolean().default(true),
  snipeTtlMinutes: z.number().int().min(1).max(1440).default(60),
});

export type ModerationSettings = z.infer<typeof moderationSettings>;

export const moderationDescriptor: SectionDescriptor = {
  id: "moderation",
  title: "Modération",
  description: "Sanctions, warns automatiques et réglages des commandes de modération.",
  group: "modération",
  fields: [
    { path: "dmOnSanction", label: "Prévenir le membre en MP lors d'une sanction", type: "boolean" },
    { path: "requireReason", label: "Raison obligatoire pour les sanctions", type: "boolean" },
    {
      path: "muteMode",
      label: "Méthode de mute",
      type: "select",
      options: [
        { value: "timeout", label: "Exclusion temporaire native Discord (recommandé)" },
        { value: "role", label: "Rôle muet" },
      ],
    },
    { path: "muteRoleId", label: "Rôle muet", type: "role" },
    { path: "warnThresholds", label: "Paliers de warns", type: "json", help: "Liste de { count, action: timeout|kick|ban|tempban, duration }." },
    { path: "warnExpiryDays", label: "Expiration des warns (jours, 0 = jamais)", type: "number", min: 0 },
    { path: "snipeEnabled", label: "Activer +snipe", type: "boolean" },
    { path: "snipeTtlMinutes", label: "Durée de disponibilité du snipe (minutes)", type: "number", min: 1 },
  ],
};
