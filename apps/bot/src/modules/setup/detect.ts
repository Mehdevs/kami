export type Kind = "text" | "voice" | "category" | "forum" | "announcement" | "stage" | "other";

export interface ChannelInfo {
  id: string;
  name: string;
  kind: Kind;
  parentId: string | null;
}

export interface RoleInfo {
  id: string;
  name: string;
  managed: boolean;
}

interface Rule<T extends string> {
  key: T;
  label: string;
  kinds: Kind[];
  names: string[];
}

export const CHANNEL_RULES = [
  { key: "welcome", label: "Accueil", kinds: ["text"], names: ["bienvenue", "welcome", "arrivees", "accueil", "accueilregles"] },
  { key: "leave", label: "Départs", kinds: ["text"], names: ["departs", "aurevoir", "goodbye", "leaves", "byebye"] },
  { key: "invites", label: "Suivi des invitations", kinds: ["text"], names: ["invitations", "invites", "invitelogs"] },
  { key: "levels", label: "Passages de niveau", kinds: ["text"], names: ["niveaux", "levels", "levelup", "rangs", "xp"] },
  { key: "tempvocHub", label: "Hub des vocaux temporaires", kinds: ["voice"], names: ["creervocal", "creerunvocal", "createvoice", "creeruneroom", "jointocreate", "tempvoc"] },
  { key: "staff", label: "Salon de gestion", kinds: ["text"], names: ["gestionserveur", "gestion", "staff", "staffchat", "moderateurs", "admin"] },
] as const satisfies readonly Rule<string>[];

export const ROLE_RULES = [
  { key: "owner", label: "Rôle de co-gestion", kinds: [], names: ["cogerant", "cogerants", "gerant", "fondateur", "owner", "proprietaire"] },
  { key: "admin", label: "Rôle de gestion", kinds: [], names: ["gestion", "admin", "administrateur", "administrateurs"] },
  { key: "mod", label: "Rôle de modération", kinds: [], names: ["moderateur", "moderateurs", "moderator", "modo", "modos", "mod", "mods"] },
] as const satisfies readonly Rule<string>[];

export type ChannelKey = (typeof CHANNEL_RULES)[number]["key"];
export type RoleKey = (typeof ROLE_RULES)[number]["key"];

export function normalize(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function score(name: string, candidates: readonly string[]): number {
  const n = normalize(name);
  if (!n) return 0;
  let best = 0;
  candidates.forEach((c, i) => {
    const weight = 1 - i / (candidates.length * 2);
    if (n === c) best = Math.max(best, 3 * weight);
    else if (n.startsWith(c) || n.endsWith(c)) best = Math.max(best, 2 * weight);
    else if (c.length >= 5 && n.includes(c)) best = Math.max(best, 1 * weight);
  });
  return best;
}

/** Les salons de logs créés par Kami ne doivent jamais être pris pour un salon du serveur. */
export function isKamiLogChannel(c: ChannelInfo, all: ChannelInfo[]): boolean {
  if (/^logs-/.test(c.name)) return true;
  const parent = c.parentId ? all.find((p) => p.id === c.parentId) : null;
  return !!parent && normalize(parent.name) === "logs";
}

export function detectChannels(all: ChannelInfo[]): Partial<Record<ChannelKey, ChannelInfo>> {
  const channels = all.filter((c) => !isKamiLogChannel(c, all));
  const out: Partial<Record<ChannelKey, ChannelInfo>> = {};
  const used = new Set<string>();
  const ranked = CHANNEL_RULES.map((rule) => {
    const matches = channels
      .filter((c) => (rule.kinds as readonly Kind[]).includes(c.kind))
      .map((c) => ({ c, s: score(c.name, rule.names) }))
      .filter((m) => m.s > 0)
      .sort((a, b) => b.s - a.s);
    return { rule, matches };
  }).sort((a, b) => (b.matches[0]?.s ?? 0) - (a.matches[0]?.s ?? 0));
  for (const { rule, matches } of ranked) {
    const pick = matches.find((m) => !used.has(m.c.id));
    if (!pick) continue;
    out[rule.key] = pick.c;
    used.add(pick.c.id);
  }
  return out;
}

export function detectRoles(roles: RoleInfo[]): Partial<Record<RoleKey, RoleInfo>> {
  const out: Partial<Record<RoleKey, RoleInfo>> = {};
  const used = new Set<string>();
  for (const rule of ROLE_RULES) {
    const pick = roles
      .filter((r) => !r.managed && !used.has(r.id))
      .map((r) => ({ r, s: score(r.name, rule.names) }))
      .filter((m) => m.s >= 2)
      .sort((a, b) => b.s - a.s)[0];
    if (!pick) continue;
    out[rule.key] = pick.r;
    used.add(pick.r.id);
  }
  return out;
}
