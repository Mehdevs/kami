import { LOG_CATEGORY_LABELS, type LogCategory } from "@kami/core";
import { Badge, type Tone } from "./ui";

export const CATEGORY_TONE: Record<LogCategory, Tone> = {
  messages: "neutral",
  members: "info",
  moderation: "warn",
  voice: "neutral",
  server: "accent",
  roles: "accent",
  invites: "info",
  boosts: "success",
  bot: "neutral",
  raid: "danger",
  dashboard: "accent",
};

export function CategoryBadge({ category }: { category: LogCategory }) {
  return <Badge tone={CATEGORY_TONE[category] ?? "neutral"}>{LOG_CATEGORY_LABELS[category] ?? category}</Badge>;
}

/** Remplace les mentions Discord brutes par une forme lisible. */
export function prettySummary(text: string): string {
  return text.replace(/<@!?(\d+)>/g, "@$1").replace(/<#(\d+)>/g, "#$1").replace(/<@&(\d+)>/g, "@&$1").replace(/<t:(\d+)(?::\w)?>/g, (_m, s: string) => new Date(Number(s) * 1000).toLocaleString("fr-FR"));
}
