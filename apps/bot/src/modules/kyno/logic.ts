/** Suivi des sorties d'épisodes : logique pure, sans Discord ni réseau. */
export interface Airing {
  id: number;
  season: number;
  number: number;
  name: string;
  at: number;
}

export interface Follow {
  showId: number;
  name: string;
  channelId: string;
  next: Airing | null;
  /** Dernier épisode annoncé, pour ne jamais l'annoncer deux fois. */
  announcedId?: number;
  checkedAt: number;
}

/** Les horaires bougent : on revérifie plusieurs fois par jour. */
export const REFRESH_MS = 6 * 3_600_000;
/** Bot resté éteint : une sortie plus vieille que ça n'est plus une nouvelle. */
export const STALE_MS = 24 * 3_600_000;
export const MAX_FOLLOWS = 25;

export type Step = "announce" | "skip" | "refresh" | "wait";

export function nextStep(follow: Follow, now: number): Step {
  if (follow.next && follow.next.at <= now) {
    return follow.next.id === follow.announcedId || now - follow.next.at > STALE_MS ? "skip" : "announce";
  }
  return now - follow.checkedAt >= REFRESH_MS ? "refresh" : "wait";
}

export function parseAiring(raw: unknown): Airing | null {
  const e = raw as { id?: unknown; season?: unknown; number?: unknown; name?: unknown; airstamp?: unknown } | null | undefined;
  const at = typeof e?.airstamp === "string" ? Date.parse(e.airstamp) : Number.NaN;
  if (!e || typeof e.id !== "number" || !Number.isFinite(at)) return null;
  return { id: e.id, season: Number(e.season) || 0, number: Number(e.number) || 0, name: typeof e.name === "string" ? e.name : "", at };
}

/** Code de partage seul, ou lien complet vers une liste Kyno. */
export function parseShareCode(input: string): string | null {
  const last = input.trim().replace(/[?#].*$/, "").replace(/\/+$/, "").split("/").pop() ?? "";
  return /^[A-Za-z0-9_-]{1,20}$/.test(last) ? last : null;
}

export interface ListItem {
  type: string;
  id: number;
  title: string;
}

/** Titres de la liste, les plus votés d'abord (ordre d'origine à égalité). */
export function rankItems(items: ListItem[], votes: { type: string; id: number; votes: number }[]): (ListItem & { votes: number })[] {
  const count = new Map(votes.map((v) => [`${v.type}:${v.id}`, v.votes]));
  return items.map((item) => ({ ...item, votes: count.get(`${item.type}:${item.id}`) ?? 0 })).sort((a, b) => b.votes - a.votes);
}
