import { env } from "@kami/core";
import { ZodError } from "zod";
import { BotError } from "./bot";
import { getSession, type Session } from "./session";

export function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { "cache-control": "no-store" } });
}

export function jsonError(message: string, status = 400, fields?: Record<string, string>): Response {
  return json({ ok: false, error: message, fields }, status);
}

export function clientIp(req: Request): string | null {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]!.trim();
  return req.headers.get("x-real-ip");
}

export function originAllowed(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return false;
  const allowed = new Set<string>();
  try {
    allowed.add(new URL(env.publicUrl).origin);
  } catch {}
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (host) {
    const proto = req.headers.get("x-forwarded-proto") ?? new URL(req.url).protocol.replace(":", "");
    allowed.add(`${proto}://${host}`);
  }
  return allowed.has(origin);
}

export function zodFields(err: ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of err.issues) {
    const key = issue.path.join(".") || "_";
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

export interface ApiCtx {
  session: Session;
  ip: string | null;
}

/** Enveloppe des route handlers authentifiés : session, CSRF (origine) pour les mutations, erreurs normalisées. */
export async function api(req: Request, fn: (ctx: ApiCtx) => Promise<Response>, options: { mutation?: boolean } = {}): Promise<Response> {
  const mutation = options.mutation ?? req.method !== "GET";
  const session = await getSession();
  if (!session) return jsonError("Session expirée, reconnecte-toi.", 401);
  if (mutation && !originAllowed(req)) return jsonError("Origine de la requête refusée.", 403);
  try {
    return await fn({ session, ip: clientIp(req) });
  } catch (err) {
    if (err instanceof ZodError) return jsonError("Données invalides.", 422, zodFields(err));
    if (err instanceof BotError) return jsonError(err.message, err.status >= 500 ? 503 : 400);
    return jsonError(err instanceof Error ? err.message : String(err), 400);
  }
}

export function validGuildId(id: string): boolean {
  return /^\d{15,22}$/.test(id);
}
