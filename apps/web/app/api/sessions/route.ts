import { dashboardSessions } from "@kami/core/db";
import { and, eq, isNull, ne } from "drizzle-orm";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { api, json, jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

const body = z.discriminatedUnion("op", [z.object({ op: z.literal("revoke"), id: z.string().min(10).max(64) }), z.object({ op: z.literal("revokeOthers") })]);

export async function POST(req: Request) {
  return api(req, async ({ session, ip }) => {
    const input = body.parse(await req.json());
    const d = db();
    if (input.op === "revoke") {
      const row = d.select().from(dashboardSessions).where(eq(dashboardSessions.id, input.id)).get();
      if (!row) return jsonError("Session introuvable.", 404);
      if (row.userId !== session.userId && !session.isCreator) return jsonError("Seul le créateur peut révoquer la session d'un autre owner.", 403);
      d.update(dashboardSessions).set({ revokedAt: Date.now() }).where(eq(dashboardSessions.id, input.id)).run();
    } else {
      d.update(dashboardSessions)
        .set({ revokedAt: Date.now() })
        .where(and(eq(dashboardSessions.userId, session.userId), ne(dashboardSessions.id, session.id), isNull(dashboardSessions.revokedAt)))
        .run();
    }
    audit(session.userId, null, `sessions:${input.op}`, input as Record<string, unknown>, ip);
    return json({ ok: true });
  });
}
