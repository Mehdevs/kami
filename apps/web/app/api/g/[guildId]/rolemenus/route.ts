import { rolemenus } from "@kami/core/db";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { api, json, jsonError, validGuildId } from "@/lib/http";

export const dynamic = "force-dynamic";

const snowflake = z.string().regex(/^\d{15,22}$/, "ID invalide");
const option = z.object({ roleId: snowflake, label: z.string().min(1).max(80), emoji: z.string().max(64).optional(), description: z.string().max(100).optional() });
const fields = {
  channelId: snowflake,
  mode: z.enum(["buttons", "select", "reactions"]),
  title: z.string().min(1).max(200),
  description: z.string().max(2000).optional(),
  options: z.array(option).min(1).max(25),
  maxValues: z.number().int().min(1).max(25).default(25),
  exclusive: z.boolean().default(false),
};

const body = z.discriminatedUnion("op", [
  z.object({ op: z.literal("create"), ...fields }),
  z.object({ op: z.literal("update"), id: z.number().int().positive(), ...fields }),
  z.object({ op: z.literal("delete"), id: z.number().int().positive() }),
]);

export async function POST(req: Request, { params }: { params: Promise<{ guildId: string }> }) {
  const { guildId } = await params;
  return api(req, async ({ session, ip }) => {
    if (!validGuildId(guildId)) return jsonError("Serveur invalide.", 404);
    const input = body.parse(await req.json());
    const d = db();
    let id: number | undefined;
    if (input.op === "delete") {
      d.delete(rolemenus).where(and(eq(rolemenus.id, input.id), eq(rolemenus.guildId, guildId))).run();
    } else {
      const values = { channelId: input.channelId, mode: input.mode, title: input.title, description: input.description ?? null, options: input.options, maxValues: input.maxValues, exclusive: input.exclusive };
      if (input.op === "create") id = d.insert(rolemenus).values({ guildId, ...values }).returning({ id: rolemenus.id }).get().id;
      else {
        d.update(rolemenus).set(values).where(and(eq(rolemenus.id, input.id), eq(rolemenus.guildId, guildId))).run();
        id = input.id;
      }
    }
    audit(session.userId, guildId, `rolemenus:${input.op}`, input as Record<string, unknown>, ip);
    return json({ ok: true, result: { id } });
  });
}
