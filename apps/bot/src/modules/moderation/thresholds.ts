import type { ModerationSettings } from "@kami/core/settings";

export type WarnThreshold = ModerationSettings["warnThresholds"][number];

/** Palier déclenché exactement au `count`-ième warn actif (le dernier défini gagne en cas de doublon). */
export function thresholdFor(count: number, thresholds: readonly WarnThreshold[]): WarnThreshold | null {
  let found: WarnThreshold | null = null;
  for (const t of thresholds) if (t.count === count) found = t;
  return found;
}

export function warnWindowStart(expiryDays: number, now = Date.now()): number {
  return expiryDays > 0 ? now - expiryDays * 86_400_000 : 0;
}
