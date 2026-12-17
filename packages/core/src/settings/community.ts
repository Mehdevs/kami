import { z } from "zod";
import type { SectionDescriptor } from "./types";

const channel = z.string().nullable().default(null);

export const welcomeSettings = z.object({
  enabled: z.boolean().default(false),
  channelId: channel,
  message: z.string().max(2000).default("Bienvenue {user.mention} sur **{server}** ! Nous sommes maintenant **{memberCount}**."),
  useEmbed: z.boolean().default(true),
  imageUrl: z.string().nullable().default(null),
  dmEnabled: z.boolean().default(false),
  dmMessage: z.string().max(2000).default("Bienvenue sur **{server}** ! Commence par lire le salon des règles."),
  autoroles: z.array(z.string()).default([]),
  botAutoroles: z.array(z.string()).default([]),
});

export const leaveSettings = z.object({
  enabled: z.boolean().default(false),
  channelId: channel,
  message: z.string().max(2000).default("**{user.tag}** a quitté le serveur. Nous sommes maintenant **{memberCount}**."),
  useEmbed: z.boolean().default(true),
});

export const invitesSettings = z.object({
  enabled: z.boolean().default(true),
  channelId: channel,
  joinMessage: z.string().max(2000).default("{user.mention} a été invité par **{inviter.tag}** qui a désormais **{invites}** invitations."),
  leaveMessage: z.string().max(2000).default("**{user.tag}** est parti. Il avait été invité par **{inviter.tag}** ({invites} invitations)."),
  fakeAccountAgeDays: z.number().int().min(0).max(365).default(7),
});

export const levelsSettings = z.object({
  enabled: z.boolean().default(false),
  textXpMin: z.number().int().min(0).max(1000).default(15),
  textXpMax: z.number().int().min(0).max(1000).default(25),
  textCooldownSec: z.number().int().min(0).max(3600).default(60),
  voiceXpPerMinute: z.number().int().min(0).max(1000).default(10),
  voiceRequireOthers: z.boolean().default(true),
  announceChannelId: channel,
  announceMessage: z.string().max(2000).default("GG {user.mention}, tu passes niveau **{level}** !"),
  ignoredChannels: z.array(z.string()).default([]),
  ignoredRoles: z.array(z.string()).default([]),
  stackRewards: z.boolean().default(true),
});

export const tempvocSettings = z.object({
  enabled: z.boolean().default(false),
  hubChannelId: channel,
  categoryId: channel,
  nameTemplate: z.string().max(100).default("🎮 {user}"),
  defaultLimit: z.number().int().min(0).max(99).default(0),
});

export const COUNTER_TYPES = ["members", "humans", "bots", "online", "voice", "boosts", "role", "channels", "roles"] as const;

export const countersSettings = z.object({
  items: z
    .array(
      z.object({
        channelId: z.string(),
        type: z.enum(COUNTER_TYPES),
        template: z.string().max(100),
        roleId: z.string().nullable().default(null),
      }),
    )
    .default([]),
});

export const soutienSettings = z.object({
  enabled: z.boolean().default(false),
  text: z.string().max(128).default(""),
  roleId: channel,
});

export const autoreactSettings = z.object({
  items: z.array(z.object({ channelId: z.string(), emojis: z.array(z.string()).max(20) })).default([]),
});

export const stickySettings = z.object({
  items: z.array(z.object({ channelId: z.string(), content: z.string().max(2000) })).default([]),
});

export const pfpSettings = z.object({
  enabled: z.boolean().default(false),
  channelId: channel,
  intervalMin: z.number().int().min(5).max(1440).default(30),
  includeBots: z.boolean().default(false),
});

const templateHelp ="Variables : {user} {user.mention} {user.tag} {user.id} {server} {memberCount} {inviter} {inviter.mention} {inviter.tag} {invites}";

export const communityDescriptors: SectionDescriptor[] = [
  {
    id: "welcome",
    title: "Bienvenue",
    description: "Message de bienvenue, MP d'accueil et rôles automatiques.",
    group: "communauté",
    fields: [
      { path: "enabled", label: "Activer", type: "boolean" },
      { path: "channelId", label: "Salon", type: "channel", channelKinds: ["text"] },
      { path: "message", label: "Message", type: "text", help: templateHelp },
      { path: "useEmbed", label: "Envoyer en embed", type: "boolean" },
      { path: "imageUrl", label: "Image (URL)", type: "string" },
      { path: "dmEnabled", label: "Envoyer un MP au nouvel arrivant", type: "boolean" },
      { path: "dmMessage", label: "Message privé", type: "text", help: templateHelp },
      { path: "autoroles", label: "Rôles automatiques (membres)", type: "roles" },
      { path: "botAutoroles", label: "Rôles automatiques (bots)", type: "roles" },
    ],
  },
  {
    id: "leave",
    title: "Départs",
    description: "Message lorsqu'un membre quitte le serveur.",
    group: "communauté",
    fields: [
      { path: "enabled", label: "Activer", type: "boolean" },
      { path: "channelId", label: "Salon", type: "channel", channelKinds: ["text"] },
      { path: "message", label: "Message", type: "text", help: templateHelp },
      { path: "useEmbed", label: "Envoyer en embed", type: "boolean" },
    ],
  },
  {
    id: "invites",
    title: "Suivi des invitations",
    description: "Qui a invité qui, classement et détection des faux comptes.",
    group: "communauté",
    fields: [
      { path: "enabled", label: "Activer", type: "boolean" },
      { path: "channelId", label: "Salon d'annonce des arrivées", type: "channel", channelKinds: ["text"] },
      { path: "joinMessage", label: "Message d'arrivée", type: "text", help: templateHelp },
      { path: "leaveMessage", label: "Message de départ", type: "text", help: templateHelp },
      { path: "fakeAccountAgeDays", label: "Compte « faux » si plus récent que (jours)", type: "number", min: 0 },
    ],
  },
  {
    id: "levels",
    title: "Niveaux",
    description: "XP textuelle et vocale, annonces et récompenses.",
    group: "communauté",
    fields: [
      { path: "enabled", label: "Activer", type: "boolean" },
      { path: "textXpMin", label: "XP min par message", type: "number", min: 0 },
      { path: "textXpMax", label: "XP max par message", type: "number", min: 0 },
      { path: "textCooldownSec", label: "Délai entre deux gains d'XP (s)", type: "number", min: 0 },
      { path: "voiceXpPerMinute", label: "XP par minute en vocal", type: "number", min: 0 },
      { path: "voiceRequireOthers", label: "XP vocale seulement si au moins 2 personnes", type: "boolean" },
      { path: "announceChannelId", label: "Salon d'annonce (vide = salon du message)", type: "channel", channelKinds: ["text"] },
      { path: "announceMessage", label: "Message de passage de niveau", type: "text", help: "{user} {user.mention} {level}" },
      { path: "ignoredChannels", label: "Salons sans XP", type: "channels" },
      { path: "ignoredRoles", label: "Rôles sans XP", type: "roles" },
      { path: "stackRewards", label: "Cumuler les rôles récompenses", type: "boolean" },
    ],
  },
  {
    id: "tempvoc",
    title: "Vocaux temporaires",
    description: "Rejoindre le salon « hub » crée un vocal personnel, supprimé quand il est vide.",
    group: "communauté",
    fields: [
      { path: "enabled", label: "Activer", type: "boolean" },
      { path: "hubChannelId", label: "Salon hub", type: "channel", channelKinds: ["voice"] },
      { path: "categoryId", label: "Catégorie des vocaux créés", type: "channel", channelKinds: ["category"] },
      { path: "nameTemplate", label: "Nom des salons", type: "string", help: "{user}" },
      { path: "defaultLimit", label: "Limite de places par défaut (0 = illimité)", type: "number", min: 0, max: 99 },
    ],
  },
  {
    id: "counters",
    title: "Compteurs",
    description: "Salons dont le nom affiche une statistique, mis à jour automatiquement.",
    group: "communauté",
    fields: [{ path: "items", label: "Compteurs", type: "json", help: "Liste de { channelId, type, template: \"👥 Membres : {count}\", roleId }." }],
  },
  {
    id: "soutien",
    title: "Soutien",
    description: "Donne un rôle aux membres dont le statut personnalisé contient un texte (ex : le lien du serveur).",
    group: "communauté",
    fields: [
      { path: "enabled", label: "Activer", type: "boolean" },
      { path: "text", label: "Texte recherché dans le statut", type: "string" },
      { path: "roleId", label: "Rôle attribué", type: "role" },
    ],
  },
  {
    id: "autoreact",
    title: "Réactions automatiques",
    description: "Le bot réagit automatiquement aux messages de certains salons.",
    group: "communauté",
    fields: [{ path: "items", label: "Règles", type: "json", help: "Liste de { channelId, emojis: [\"👍\", \"👎\"] }." }],
  },
  {
    id: "sticky",
    title: "Messages épinglés en bas",
    description: "Un message qui reste toujours en bas du salon.",
    group: "communauté",
    fields: [{ path: "items", label: "Messages", type: "json", help: "Liste de { channelId, content }." }],
  },
  {
    id: "pfp",
    title: "Photos de profil (setpp)",
    description: "Publie régulièrement la photo de profil d'un membre au hasard dans un salon.",
    group: "communauté",
    fields: [
      { path: "enabled", label: "Activer", type: "boolean" },
      { path: "channelId", label: "Salon", type: "channel", channelKinds: ["text"] },
      { path: "intervalMin", label: "Intervalle (minutes)", type: "number", min: 5, max: 1440 },
      { path: "includeBots", label: "Inclure les bots", type: "boolean" },
    ],
  },
];
