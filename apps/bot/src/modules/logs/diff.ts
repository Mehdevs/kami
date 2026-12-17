import { PermissionFlagsBits } from "discord.js";

const PERMISSION_LABELS: Record<string, string> = {
  CreateInstantInvite: "Créer une invitation",
  KickMembers: "Expulser des membres",
  BanMembers: "Bannir des membres",
  Administrator: "Administrateur",
  ManageChannels: "Gérer les salons",
  ManageGuild: "Gérer le serveur",
  AddReactions: "Ajouter des réactions",
  ViewAuditLog: "Voir les logs du serveur",
  PrioritySpeaker: "Voix prioritaire",
  Stream: "Vidéo / stream",
  ViewChannel: "Voir le salon",
  SendMessages: "Envoyer des messages",
  SendTTSMessages: "Envoyer des messages TTS",
  ManageMessages: "Gérer les messages",
  EmbedLinks: "Intégrer des liens",
  AttachFiles: "Joindre des fichiers",
  ReadMessageHistory: "Voir l'historique",
  MentionEveryone: "Mentionner @everyone",
  UseExternalEmojis: "Emojis externes",
  ViewGuildInsights: "Voir les statistiques",
  Connect: "Se connecter (vocal)",
  Speak: "Parler (vocal)",
  MuteMembers: "Rendre muets des membres",
  DeafenMembers: "Mettre en sourdine des membres",
  MoveMembers: "Déplacer des membres",
  UseVAD: "Détection de la voix",
  ChangeNickname: "Changer de pseudo",
  ManageNicknames: "Gérer les pseudos",
  ManageRoles: "Gérer les rôles",
  ManageWebhooks: "Gérer les webhooks",
  ManageGuildExpressions: "Gérer les expressions",
  ManageEmojisAndStickers: "Gérer les emojis et autocollants",
  UseApplicationCommands: "Utiliser les commandes d'application",
  RequestToSpeak: "Demande de parole",
  ManageEvents: "Gérer les événements",
  ManageThreads: "Gérer les fils",
  CreatePublicThreads: "Créer des fils publics",
  CreatePrivateThreads: "Créer des fils privés",
  UseExternalStickers: "Autocollants externes",
  SendMessagesInThreads: "Envoyer des messages dans les fils",
  UseEmbeddedActivities: "Utiliser les activités",
  ModerateMembers: "Exclure temporairement",
  ViewCreatorMonetizationAnalytics: "Statistiques de monétisation",
  UseSoundboard: "Utiliser le soundboard",
  CreateGuildExpressions: "Créer des expressions",
  CreateEvents: "Créer des événements",
  UseExternalSounds: "Sons externes",
  SendVoiceMessages: "Envoyer des messages vocaux",
  SendPolls: "Créer des sondages",
  UseExternalApps: "Utiliser des applications externes",
  PinMessages: "Épingler des messages",
  BypassSlowmode: "Ignorer le mode lent",
};

function humanize(key: string): string {
  return key.replace(/([a-z])([A-Z])/g, "$1 $2");
}

const ENTRIES = Object.entries(PermissionFlagsBits) as [string, bigint][];

export function permissionNames(bits: bigint): string[] {
  const seen = new Set<bigint>();
  const out: string[] = [];
  for (const [key, flag] of ENTRIES) {
    if ((bits & flag) === flag && flag !== 0n && !seen.has(flag)) {
      seen.add(flag);
      out.push(PERMISSION_LABELS[key] ?? humanize(key));
    }
  }
  return out;
}

export function diffBits(before: bigint, after: bigint): { added: string[]; removed: string[] } {
  return { added: permissionNames(after & ~before), removed: permissionNames(before & ~after) };
}

export interface OverwriteLike {
  id: string;
  type: number;
  allow: bigint;
  deny: bigint;
}

export interface OverwriteChange {
  id: string;
  type: number;
  kind: "added" | "removed" | "changed";
  allowAdded: string[];
  allowRemoved: string[];
  denyAdded: string[];
  denyRemoved: string[];
}

export function diffOverwrites(before: OverwriteLike[], after: OverwriteLike[]): OverwriteChange[] {
  const out: OverwriteChange[] = [];
  const oldMap = new Map(before.map((o) => [o.id, o]));
  const newMap = new Map(after.map((o) => [o.id, o]));
  for (const [id, n] of newMap) {
    const o = oldMap.get(id);
    const allow = diffBits(o?.allow ?? 0n, n.allow);
    const deny = diffBits(o?.deny ?? 0n, n.deny);
    if (!o) {
      out.push({ id, type: n.type, kind: "added", allowAdded: allow.added, allowRemoved: [], denyAdded: deny.added, denyRemoved: [] });
    } else if (o.allow !== n.allow || o.deny !== n.deny) {
      out.push({ id, type: n.type, kind: "changed", allowAdded: allow.added, allowRemoved: allow.removed, denyAdded: deny.added, denyRemoved: deny.removed });
    }
  }
  for (const [id, o] of oldMap) {
    if (!newMap.has(id)) {
      out.push({ id, type: o.type, kind: "removed", allowAdded: [], allowRemoved: permissionNames(o.allow), denyAdded: [], denyRemoved: permissionNames(o.deny) });
    }
  }
  return out;
}

export function formatOverwriteChange(c: OverwriteChange, everyoneId?: string): string {
  const target = c.type === 0 ? (c.id === everyoneId ? "@everyone" : `<@&${c.id}>`) : `<@${c.id}>`;
  const head = c.kind === "added" ? `➕ ${target}` : c.kind === "removed" ? `➖ ${target}` : `✏️ ${target}`;
  const lines = [head];
  if (c.allowAdded.length) lines.push(`  ✅ Autorisé : ${c.allowAdded.join(", ")}`);
  if (c.denyAdded.length) lines.push(`  ⛔ Refusé : ${c.denyAdded.join(", ")}`);
  if (c.kind === "removed") {
    if (c.allowRemoved.length || c.denyRemoved.length) lines.push("  ↺ Surcharge supprimée");
  } else {
    if (c.allowRemoved.length) lines.push(`  ↺ Autorisation retirée : ${c.allowRemoved.join(", ")}`);
    if (c.denyRemoved.length) lines.push(`  ↺ Refus retiré : ${c.denyRemoved.join(", ")}`);
  }
  return lines.join("\n");
}

export function formatValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "*aucun*";
  if (typeof value === "boolean") return value ? "Oui" : "Non";
  return String(value);
}

export interface FieldPair {
  label: string;
  before: unknown;
  after: unknown;
}

export function diffFields(pairs: FieldPair[]): { label: string; before: string; after: string }[] {
  return pairs
    .filter((p) => formatValue(p.before) !== formatValue(p.after))
    .map((p) => ({ label: p.label, before: formatValue(p.before), after: formatValue(p.after) }));
}

export function sanitizeFileName(name: string): string {
  const cleaned = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/^[._]+/, "")
    .replace(/_+/g, "_")
    .slice(0, 100);
  return cleaned || "fichier";
}

export function clip(text: string, max = 1024): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}
