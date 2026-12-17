import type { Client } from "discord.js";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Tone } from "./theme";

interface IconDef {
  lucide: string;
  tone: Tone;
  fallback: string;
}

export const ICONS = {
  ok: { lucide: "check", tone: "moss", fallback: "✅" },
  no: { lucide: "x", tone: "blood", fallback: "❌" },
  warn: { lucide: "triangle-alert", tone: "gold", fallback: "⚠️" },
  info: { lucide: "info", tone: "indigo", fallback: "ℹ️" },
  help: { lucide: "circle-help", tone: "indigo", fallback: "❔" },
  shield: { lucide: "shield", tone: "vermillion", fallback: "🛡️" },
  shieldAlert: { lucide: "shield-alert", tone: "blood", fallback: "🚨" },
  shieldCheck: { lucide: "shield-check", tone: "moss", fallback: "🛡️" },
  ban: { lucide: "ban", tone: "blood", fallback: "⛔" },
  gavel: { lucide: "gavel", tone: "vermillion", fallback: "⚖️" },
  user: { lucide: "user", tone: "indigo", fallback: "👤" },
  users: { lucide: "users", tone: "indigo", fallback: "👥" },
  userPlus: { lucide: "user-plus", tone: "moss", fallback: "📥" },
  userMinus: { lucide: "user-minus", tone: "blood", fallback: "📤" },
  crown: { lucide: "crown", tone: "gold", fallback: "👑" },
  key: { lucide: "key-round", tone: "gold", fallback: "🔑" },
  lock: { lucide: "lock", tone: "vermillion", fallback: "🔒" },
  unlock: { lucide: "lock-open", tone: "moss", fallback: "🔓" },
  trash: { lucide: "trash-2", tone: "blood", fallback: "🗑️" },
  message: { lucide: "message-square", tone: "indigo", fallback: "💬" },
  mic: { lucide: "mic", tone: "indigo", fallback: "🎙️" },
  voice: { lucide: "volume-2", tone: "indigo", fallback: "🔊" },
  hash: { lucide: "hash", tone: "indigo", fallback: "#️⃣" },
  settings: { lucide: "settings", tone: "stone", fallback: "⚙️" },
  wrench: { lucide: "wrench", tone: "stone", fallback: "🔧" },
  zap: { lucide: "zap", tone: "gold", fallback: "⚡" },
  clock: { lucide: "clock", tone: "indigo", fallback: "🕒" },
  calendar: { lucide: "calendar", tone: "indigo", fallback: "📅" },
  timer: { lucide: "timer", tone: "gold", fallback: "⏳" },
  trophy: { lucide: "trophy", tone: "gold", fallback: "🏆" },
  star: { lucide: "star", tone: "gold", fallback: "⭐" },
  gift: { lucide: "gift", tone: "vermillion", fallback: "🎁" },
  party: { lucide: "party-popper", tone: "vermillion", fallback: "🎉" },
  sparkles: { lucide: "sparkles", tone: "gold", fallback: "✨" },
  download: { lucide: "download", tone: "moss", fallback: "📥" },
  package: { lucide: "package", tone: "gold", fallback: "📦" },
  scroll: { lucide: "scroll-text", tone: "gold", fallback: "📜" },
  bug: { lucide: "bug", tone: "vermillion", fallback: "🐞" },
  flask: { lucide: "flask-conical", tone: "indigo", fallback: "🧪" },
  gamepad: { lucide: "gamepad-2", tone: "vermillion", fallback: "🎮" },
  swords: { lucide: "swords", tone: "vermillion", fallback: "⚔️" },
  eye: { lucide: "eye", tone: "indigo", fallback: "👁️" },
  bell: { lucide: "bell", tone: "gold", fallback: "🔔" },
  link: { lucide: "link", tone: "indigo", fallback: "🔗" },
  globe: { lucide: "globe", tone: "indigo", fallback: "🌐" },
  translate: { lucide: "languages", tone: "indigo", fallback: "🌐" },
  activity: { lucide: "activity", tone: "indigo", fallback: "📈" },
  chart: { lucide: "chart-column", tone: "indigo", fallback: "📊" },
  tasks: { lucide: "list-checks", tone: "moss", fallback: "📋" },
  file: { lucide: "file-text", tone: "indigo", fallback: "📄" },
  flag: { lucide: "flag", tone: "vermillion", fallback: "🚩" },
  rocket: { lucide: "rocket", tone: "vermillion", fallback: "🚀" },
  server: { lucide: "server", tone: "indigo", fallback: "🖥️" },
  database: { lucide: "database", tone: "indigo", fallback: "🗄️" },
  history: { lucide: "history", tone: "indigo", fallback: "🕘" },
  refresh: { lucide: "refresh-cw", tone: "indigo", fallback: "🔄" },
  prev: { lucide: "chevron-left", tone: "vermillion", fallback: "◀️" },
  next: { lucide: "chevron-right", tone: "vermillion", fallback: "▶️" },
  plus: { lucide: "plus", tone: "moss", fallback: "➕" },
  edit: { lucide: "pencil", tone: "indigo", fallback: "✏️" },
  search: { lucide: "search", tone: "indigo", fallback: "🔎" },
  megaphone: { lucide: "megaphone", tone: "vermillion", fallback: "📣" },
  heart: { lucide: "heart", tone: "vermillion", fallback: "❤️" },
  ticket: { lucide: "ticket", tone: "gold", fallback: "🎟️" },
  hammer: { lucide: "hammer", tone: "vermillion", fallback: "🔨" },
  image: { lucide: "image", tone: "indigo", fallback: "🖼️" },
  vote: { lucide: "vote", tone: "indigo", fallback: "🗳️" },
  door: { lucide: "door-open", tone: "moss", fallback: "🚪" },
  leave: { lucide: "log-out", tone: "blood", fallback: "🚪" },
  verified: { lucide: "badge-check", tone: "moss", fallback: "✔️" },
} as const satisfies Record<string, IconDef>;

export type IconName = keyof typeof ICONS;

export const ICONS_DIR = join(process.cwd(), "assets", "icons");

export function emojiName(name: IconName): string {
  return `k_${name.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)}`;
}

const resolved = new Map<IconName, { id: string; name: string }>();

/** `<:k_ok:123>` si l'emoji d'application est synchronisé, sinon l'emoji Unicode de secours. */
export function icon(name: IconName): string {
  const e = resolved.get(name);
  return e ? `<:${e.name}:${e.id}>` : ICONS[name].fallback;
}

/** Pour les boutons et menus (`setEmoji`). */
export function iconEmoji(name: IconName): string | { id: string; name: string } {
  return resolved.get(name) ?? ICONS[name].fallback;
}

/** Synchronise les icônes en emojis d'application : crée celles qui manquent, ne touche pas aux autres. */
export async function syncIcons(client: Client): Promise<{ created: number; total: number }> {
  const app = client.application;
  if (!app) return { created: 0, total: 0 };
  const existing = await app.emojis.fetch();
  const byName = new Map(existing.map((e) => [e.name ?? "", e]));
  let created = 0;
  for (const name of Object.keys(ICONS) as IconName[]) {
    const ename = emojiName(name);
    let emoji = byName.get(ename);
    const file = join(ICONS_DIR, `${ename}.png`);
    if (!emoji && existsSync(file)) {
      emoji = await app.emojis.create({ attachment: readFileSync(file), name: ename });
      created++;
    }
    if (emoji) resolved.set(name, { id: emoji.id, name: ename });
  }
  return { created, total: resolved.size };
}
