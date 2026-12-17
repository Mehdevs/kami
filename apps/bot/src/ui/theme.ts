export const PALETTE = {
  ink: "#1B1B1B",
  inkSoft: "#3A3632",
  paper: "#F2EBDD",
  paperDeep: "#E4D9C3",
  vermillion: "#D2452D",
  indigo: "#2B4C7E",
  moss: "#5B7553",
  gold: "#B8893B",
  blood: "#8E1B1B",
  sakura: "#D98880",
  stone: "#7A7268",
} as const;

export type Tone = keyof typeof PALETTE;

export const hex = (tone: Tone): number => parseInt(PALETTE[tone].slice(1), 16);

/** Liseré des conteneurs Components V2 selon le domaine. */
export const ACCENT = {
  kami: hex("vermillion"),
  success: hex("moss"),
  error: hex("blood"),
  warn: hex("gold"),
  info: hex("indigo"),
  raid: hex("blood"),
  moderation: hex("vermillion"),
  logs: hex("indigo"),
  gold: hex("gold"),
  community: hex("sakura"),
  neutral: hex("stone"),
} as const;

export type AccentKey = keyof typeof ACCENT;
