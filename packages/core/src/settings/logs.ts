import { z } from "zod";
import { LOG_CATEGORIES, LOG_CATEGORY_LABELS, type LogCategory } from "../logs";
import type { SectionDescriptor } from "./types";

const channel = z.string().nullable().default(null);

export const logsSettings = z.object({
  enabled: z.boolean().default(true),
  channels: z
    .object(Object.fromEntries(LOG_CATEGORIES.map((c) => [c, channel])) as Record<LogCategory, typeof channel>)
    .prefault({}),
  ignoredChannels: z.array(z.string()).default([]),
  ignoreBots: z.boolean().default(true),
  archiveAttachments: z.boolean().default(true),
  maxAttachmentMb: z.number().int().min(1).max(500).default(25),
  retentionDays: z.number().int().min(1).max(3650).default(180),
  messageCacheDays: z.number().int().min(1).max(365).default(30),
  logCommandUsage: z.boolean().default(true),
  newAccountAlertDays: z.number().int().min(0).max(365).default(7),
});

export const logsDescriptor: SectionDescriptor = {
  id: "logs",
  title: "Logs",
  description: "Salons de logs par catégorie. Tout est aussi enregistré en base et consultable dans le dashboard.",
  group: "sécurité",
  fields: [
    { path: "enabled", label: "Activer les logs", type: "boolean" },
    ...LOG_CATEGORIES.map((c) => ({
      path: `channels.${c}`,
      label: `Salon : ${LOG_CATEGORY_LABELS[c]}`,
      type: "channel" as const,
      channelKinds: ["text" as const],
    })),
    { path: "ignoredChannels", label: "Salons ignorés", type: "channels" },
    { path: "ignoreBots", label: "Ignorer les messages des bots", type: "boolean" },
    { path: "archiveAttachments", label: "Archiver localement les pièces jointes", type: "boolean", help: "Permet de récupérer une image même après suppression du message." },
    { path: "maxAttachmentMb", label: "Taille max d'une pièce jointe archivée (Mo)", type: "number", min: 1, max: 500 },
    { path: "retentionDays", label: "Durée de conservation des logs (jours)", type: "number", min: 1, max: 3650 },
    { path: "messageCacheDays", label: "Durée de conservation du cache de messages (jours)", type: "number", min: 1, max: 365 },
    { path: "logCommandUsage", label: "Logger chaque commande exécutée", type: "boolean" },
    { path: "newAccountAlertDays", label: "Alerte « compte récent » à l'arrivée si plus jeune que (jours, 0 = jamais)", type: "number", min: 0, max: 365 },
  ],
};
