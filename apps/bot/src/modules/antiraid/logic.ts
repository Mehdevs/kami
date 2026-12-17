import { parseDuration } from "@kami/core";

export class SlidingWindow {
  private hits = new Map<string, { at: number; ref?: string }[]>();

  hit(key: string, windowMs: number, count = 1, ref?: string, now = Date.now()): number {
    const list = (this.hits.get(key) ?? []).filter((h) => now - h.at < windowMs);
    for (let i = 0; i < count; i++) list.push({ at: now, ref });
    this.hits.set(key, list);
    return list.length;
  }

  refs(key: string): string[] {
    return (this.hits.get(key) ?? []).map((h) => h.ref).filter((r): r is string => !!r);
  }

  reset(key: string): void {
    this.hits.delete(key);
  }

  gc(maxAgeMs: number, now = Date.now()): void {
    for (const [key, list] of this.hits) {
      const kept = list.filter((h) => now - h.at < maxAgeMs);
      if (kept.length) this.hits.set(key, kept);
      else this.hits.delete(key);
    }
  }

  size(): number {
    return this.hits.size;
  }
}

export interface LimitArg {
  enabled: boolean;
  limit?: number;
  windowSec?: number;
}

const ON = new Set(["on", "oui", "true", "enable", "activer", "1"]);
const OFF = new Set(["off", "non", "false", "disable", "desactiver", "désactiver", "0"]);

/** Accepte `on`, `off`, `N`, ou `N/durée` (ex : `3/10s`). */
export function parseLimitArg(raw: string): LimitArg | null {
  const v = raw.trim().toLowerCase();
  if (ON.has(v)) return { enabled: true };
  if (OFF.has(v)) return { enabled: false };
  const m = v.match(/^(\d{1,4})(?:\s*\/\s*(\S+))?$/);
  if (!m) return null;
  const limit = Number(m[1]);
  if (limit < 1 || limit > 1000) return null;
  if (!m[2]) return { enabled: true, limit };
  const ms = /^\d+$/.test(m[2]) ? Number(m[2]) * 1000 : parseDuration(m[2]);
  if (!ms) return null;
  const windowSec = Math.max(1, Math.round(ms / 1000));
  if (windowSec > 3600) return null;
  return { enabled: true, limit, windowSec };
}

const INVITE_RE = /(?:https?:\/\/)?(?:www\.)?(?:discord(?:app)?\.com\/invite|discord\.(?:gg|io|me|li)|dsc\.gg)\/[\w-]+/i;
const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>()]+/gi;

function hostOf(raw: string): string | null {
  try {
    return new URL(raw.startsWith("www.") ? `http://${raw}` : raw).hostname.toLowerCase();
  } catch {
    return null;
  }
}

function allowedHost(host: string, allowed: string[]): boolean {
  return allowed.some((d) => {
    const domain = d.toLowerCase().replace(/^\*?\./, "");
    return host === domain || host.endsWith(`.${domain}`);
  });
}

export function detectLink(content: string, type: "all" | "invites", allowedDomains: string[] = []): boolean {
  if (INVITE_RE.test(content)) return true;
  if (type === "invites") return false;
  for (const match of content.matchAll(URL_RE)) {
    const host = hostOf(match[0]);
    if (!host || !allowedHost(host, allowedDomains)) return true;
  }
  return false;
}
