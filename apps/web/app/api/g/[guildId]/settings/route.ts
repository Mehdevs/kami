import { isSectionId } from "@kami/core/settings";
import { audit } from "@/lib/audit";
import { reloadGuild } from "@/lib/bot";
import { api, json, jsonError, validGuildId, zodFields } from "@/lib/http";
import { safeSection, writeSection } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ guildId: string }> }) {
  const { guildId } = await params;
  return api(req, async ({ session, ip }) => {
    if (!validGuildId(guildId)) return jsonError("Serveur invalide.", 404);
    const body = (await req.json().catch(() => null)) as { section?: string; value?: unknown } | null;
    if (!body?.section || !isSectionId(body.section)) return jsonError("Section inconnue.", 404);
    const check = safeSection(body.section, body.value);
    if (!check.success) return jsonError("Certains champs sont invalides.", 422, zodFields(check.error));
    writeSection(guildId, body.section, body.value);
    const live = await reloadGuild(guildId);
    audit(session.userId, guildId, `settings:${body.section}`, { value: body.value as Record<string, unknown> }, ip);
    return json({ ok: true, live });
  });
}
