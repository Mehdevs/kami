import { env } from "@kami/core";
import { type ActionName, type BotStatus, type GuildMeta, INTERNAL_ROUTES, type MemberSummary } from "@kami/core/api";

export class BotError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

function baseUrl(): string {
  return `http://127.0.0.1:${env.internalApiPort}`;
}

function authHeaders(actorId?: string): Record<string, string> {
  const h: Record<string, string> = { authorization: `Bearer ${env.internalApiSecret}` };
  if (actorId) h["x-kami-actor"] = actorId;
  return h;
}

export async function botFetch<T>(path: string, init: { method?: string; body?: unknown; actorId?: string; timeoutMs?: number } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${baseUrl()}${path}`, {
      method: init.method ?? "GET",
      headers: { ...authHeaders(init.actorId), ...(init.body !== undefined ? { "content-type": "application/json" } : {}) },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(init.timeoutMs ?? 8000),
    });
  } catch {
    throw new BotError("Le bot est hors ligne ou ne répond pas.", 503);
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new BotError(data?.error ?? `Erreur du bot (${res.status})`, res.status);
  return data;
}

export async function getBotStatus(): Promise<BotStatus | null> {
  try {
    return await botFetch<BotStatus>(INTERNAL_ROUTES.status, { timeoutMs: 2500 });
  } catch {
    return null;
  }
}

export async function getGuildMeta(guildId: string): Promise<GuildMeta | null> {
  try {
    return await botFetch<GuildMeta>(INTERNAL_ROUTES.guildMeta(guildId), { timeoutMs: 4000 });
  } catch {
    return null;
  }
}

export function searchMembers(guildId: string, q: string): Promise<MemberSummary[]> {
  return botFetch<MemberSummary[]>(INTERNAL_ROUTES.memberSearch(guildId, q), { timeoutMs: 6000 });
}

export async function runAction(guildId: string, action: ActionName, input: unknown, actorId: string): Promise<unknown> {
  const res = await botFetch<{ ok: boolean; result?: unknown }>(INTERNAL_ROUTES.action(guildId, action), {
    method: "POST",
    body: input ?? {},
    actorId,
    timeoutMs: action.startsWith("backup.") ? 300_000 : 60_000,
  });
  return res.result;
}

export async function reloadGuild(guildId: string): Promise<boolean> {
  try {
    await botFetch(INTERNAL_ROUTES.reloadSettings(guildId), { method: "POST", body: {}, timeoutMs: 3000 });
    return true;
  } catch {
    return false;
  }
}

export async function reloadPerms(): Promise<boolean> {
  try {
    await botFetch("/perms/reload", { method: "POST", body: {}, timeoutMs: 3000 });
    return true;
  } catch {
    return false;
  }
}

export async function fetchUser(userId: string): Promise<{ id: string; tag: string; avatar: string | null; bot: boolean } | null> {
  try {
    return await botFetch(INTERNAL_ROUTES.user(userId), { timeoutMs: 4000 });
  } catch {
    return null;
  }
}

export async function openEventStream(signal: AbortSignal): Promise<Response> {
  return fetch(`${baseUrl()}${INTERNAL_ROUTES.events}`, { headers: authHeaders(), cache: "no-store", signal });
}
