import { z } from "zod";
import type { SectionDescriptor } from "./types";

export const generalSettings = z.object({
  prefix: z.string().min(1).max(5).default("+"),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#d2452d"),
  footer: z.string().max(100).default("Fucord"),
  deleteCommandMessages: z.boolean().default(false),
  silentPermissionErrors: z.boolean().default(false),
});

export const generalDescriptor: SectionDescriptor = {
  id: "general",
  title: "Général",
  description: "Préfixe, couleur des embeds et comportement de base du bot.",
  group: "général",
  fields: [
    { path: "prefix", label: "Préfixe", type: "string", help: "Préfixe des commandes texte (en plus des commandes slash)." },
    { path: "color", label: "Couleur des embeds", type: "color" },
    { path: "footer", label: "Pied de page des embeds", type: "string" },
    { path: "deleteCommandMessages", label: "Supprimer les messages de commande", type: "boolean" },
    { path: "silentPermissionErrors", label: "Ignorer silencieusement les commandes non autorisées", type: "boolean" },
  ],
};
