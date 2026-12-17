export function xpForLevel(level: number): number {
  return 5 * level * level + 50 * level + 100;
}

export function totalXpForLevel(level: number): number {
  let total = 0;
  for (let l = 0; l < level; l++) total += xpForLevel(l);
  return total;
}

export function levelFromXp(xp: number): number {
  let level = 0;
  let remaining = xp;
  while (remaining >= xpForLevel(level)) {
    remaining -= xpForLevel(level);
    level++;
  }
  return level;
}

export interface LevelProgress {
  level: number;
  current: number;
  needed: number;
  ratio: number;
}

export function levelProgress(xp: number): LevelProgress {
  const level = levelFromXp(xp);
  const current = xp - totalXpForLevel(level);
  const needed = xpForLevel(level);
  return { level, current, needed, ratio: needed ? current / needed : 0 };
}

export function progressBar(ratio: number, size = 14): string {
  const filled = Math.max(0, Math.min(size, Math.round(ratio * size)));
  return `${"▰".repeat(filled)}${"▱".repeat(size - filled)}`;
}

export function randomXp(min: number, max: number, rng: () => number = Math.random): number {
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  return lo + Math.floor(rng() * (hi - lo + 1));
}

export interface InviteCounts {
  normal: number;
  left: number;
  fake: number;
  bonus: number;
}

export function inviteTotal(c: InviteCounts): number {
  return c.normal - c.left + c.bonus;
}

export interface InviteSnapshot {
  code: string;
  uses: number;
  maxUses: number;
}

/**
 * Identifie l'invitation utilisée en comparant l'état avant/après l'arrivée.
 * `vanished` : invitations disparues récemment (supprimées par Discord quand maxUses est atteint).
 */
export function detectUsedInvite(before: Map<string, InviteSnapshot>, after: Map<string, InviteSnapshot>, vanished: InviteSnapshot[] = []): string | null {
  const increased = [...after.values()].filter((inv) => inv.uses > (before.get(inv.code)?.uses ?? 0));
  if (increased.length === 1) return increased[0]!.code;
  if (increased.length > 1) return null;
  const candidates = [
    ...[...before.values()].filter((inv) => !after.has(inv.code)),
    ...vanished,
  ].filter((inv) => inv.maxUses > 0 && inv.uses + 1 >= inv.maxUses);
  const unique = [...new Map(candidates.map((c) => [c.code, c])).values()];
  return unique.length === 1 ? unique[0]!.code : null;
}

export function drawWinners<T>(pool: readonly T[], count: number, rng: () => number = Math.random): T[] {
  const copy = [...pool];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy.slice(0, Math.max(0, count));
}

export function renderCounter(template: string, value: number): string {
  const formatted = value.toLocaleString("fr-FR").replace(/ | /g, " ");
  const name = template.includes("{count}") ? template.replaceAll("{count}", formatted) : `${template} ${formatted}`;
  return name.slice(0, 100);
}

export interface RewardRule {
  threshold: number;
  roleId: string;
}

/** Rôles à posséder / retirer pour une valeur donnée (niveau ou invitations). */
export function rewardPlan(rules: readonly RewardRule[], value: number, stack: boolean): { keep: string[]; remove: string[] } {
  const sorted = [...rules].sort((a, b) => a.threshold - b.threshold);
  const eligible = sorted.filter((r) => r.threshold <= value);
  const keepRules = stack ? eligible : eligible.slice(-1);
  const keep = [...new Set(keepRules.map((r) => r.roleId))];
  const remove = [...new Set(sorted.map((r) => r.roleId))].filter((id) => !keep.includes(id));
  return { keep, remove };
}

const EMOJI_RE = /^(<a?:\w{2,32}:\d{15,22}>|\p{Extended_Pictographic}(️|‍\p{Extended_Pictographic}|\p{Emoji_Modifier})*|[\u{1F1E6}-\u{1F1FF}]{2}|[0-9#*]️?⃣)$/u;

export function isEmoji(raw: string): boolean {
  return EMOJI_RE.test(raw);
}

export function emojiKey(raw: string): string {
  const custom = raw.match(/^<a?:\w+:(\d+)>$/);
  return custom ? custom[1]! : raw.replace(/️/g, "");
}

export interface PrizeFlags {
  prize: string;
  channelId?: string;
  roleId?: string;
  minLevel?: number;
  minInvites?: number;
  minAccountAgeDays?: number;
}

/** Extrait `--role @x --level 5 --invites 3 --age 7` et un `#salon` final du texte du prix (mode préfixe). */
export function parsePrizeFlags(text: string): PrizeFlags {
  const out: PrizeFlags = { prize: text };
  let rest = text;
  const take = (re: RegExp): string | undefined => {
    const m = rest.match(re);
    if (!m) return undefined;
    rest = rest.replace(m[0], " ");
    return m[1];
  };
  const role = take(/--role\s+<@&(\d+)>/i) ?? take(/--role\s+(\d{15,22})/i);
  const level = take(/--(?:level|niveau)\s+(\d+)/i);
  const invites = take(/--invites?\s+(\d+)/i);
  const age = take(/--(?:age|âge)\s+(\d+)/i);
  const channel = take(/<#(\d{15,22})>\s*$/);
  if (role) out.roleId = role;
  if (level) out.minLevel = Number(level);
  if (invites) out.minInvites = Number(invites);
  if (age) out.minAccountAgeDays = Number(age);
  if (channel) out.channelId = channel;
  out.prize = rest.replace(/\s+/g, " ").trim();
  return out;
}
