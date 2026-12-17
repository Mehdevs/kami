import { type ActionName, actionSchemas } from "@kami/core/api";
import { audit } from "@/lib/audit";
import { runAction } from "@/lib/bot";
import { api, json, jsonError, validGuildId, zodFields } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ guildId: string }> }) {
  const { guildId } = await params;
  return api(req, async ({ session, ip }) => {
    if (!validGuildId(guildId)) return jsonError("Serveur invalide.", 404);
    const body = (await req.json().catch(() => null)) as { action?: string; input?: unknown } | null;
    const name = body?.action;
    if (!name || !(name in actionSchemas)) return jsonError(`Action inconnue : ${name ?? "?"}`, 404);
    const action = name as ActionName;
    const parsed = actionSchemas[action].safeParse(body?.input ?? {});
    if (!parsed.success) return jsonError("Données invalides.", 422, zodFields(parsed.error));
    const result = await runAction(guildId, action, parsed.data, session.userId);
    audit(session.userId, guildId, `action:${action}`, { input: parsed.data as Record<string, unknown> }, ip);
    return json({ ok: true, result });
  });
}
