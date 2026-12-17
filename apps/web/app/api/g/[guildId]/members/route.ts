import { searchMembers } from "@/lib/bot";
import { api, json, jsonError, validGuildId } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ guildId: string }> }) {
  const { guildId } = await params;
  return api(req, async () => {
    if (!validGuildId(guildId)) return jsonError("Serveur invalide.", 404);
    const q = new URL(req.url).searchParams.get("q")?.trim() ?? "";
    if (q.length < 2) return json([]);
    return json(await searchMembers(guildId, q.slice(0, 64)));
  });
}
