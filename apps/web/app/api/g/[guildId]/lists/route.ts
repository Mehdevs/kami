import { blacklistRank, botOwners, permRoles, publicChannels, whitelist } from "@kami/core/db";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { reloadPerms } from "@/lib/bot";
import { db } from "@/lib/db";
import { api, json, jsonError, validGuildId } from "@/lib/http";

export const dynamic = "force-dynamic";

const id = z.string().regex(/^\d{15,22}$/, "ID Discord invalide");
const body = z.discriminatedUnion("list", [
  z.object({ list: z.literal("owner"), op: z.enum(["add", "remove", "clear"]), userId: id.optional() }),
  z.object({ list: z.literal("wl"), op: z.enum(["add", "remove", "clear"]), userId: id.optional() }),
  z.object({ list: z.literal("blrank"), op: z.enum(["add", "remove", "clear"]), userId: id.optional() }),
  z.object({ list: z.literal("perm"), op: z.enum(["add", "remove", "clear"]), roleId: id.optional(), perm: z.enum(["mods", "admin", "owner", "giveaway"]).optional() }),
  z.object({ list: z.literal("public"), op: z.enum(["add", "remove", "clear"]), channelId: id.optional() }),
]);

export async function POST(req: Request, { params }: { params: Promise<{ guildId: string }> }) {
  const { guildId } = await params;
  return api(req, async ({ session, ip }) => {
    if (!validGuildId(guildId)) return jsonError("Serveur invalide.", 404);
    const input = body.parse(await req.json());
    const d = db();
    const need = <T,>(v: T | undefined, what: string): T => {
      if (v === undefined) throw new Error(`${what} manquant.`);
      return v;
    };

    switch (input.list) {
      case "owner": {
        if (!session.isCreator) return jsonError("Seul le créateur peut gérer les owners.", 403);
        if (input.op === "clear") d.delete(botOwners).run();
        else if (input.op === "add") d.insert(botOwners).values({ userId: need(input.userId, "Utilisateur"), addedBy: session.userId }).onConflictDoNothing().run();
        else d.delete(botOwners).where(eq(botOwners.userId, need(input.userId, "Utilisateur"))).run();
        break;
      }
      case "wl": {
        if (input.op === "clear") d.delete(whitelist).where(eq(whitelist.guildId, guildId)).run();
        else if (input.op === "add") d.insert(whitelist).values({ guildId, userId: need(input.userId, "Utilisateur"), addedBy: session.userId }).onConflictDoNothing().run();
        else d.delete(whitelist).where(and(eq(whitelist.guildId, guildId), eq(whitelist.userId, need(input.userId, "Utilisateur")))).run();
        break;
      }
      case "blrank": {
        if (input.op === "clear") d.delete(blacklistRank).run();
        else if (input.op === "add") d.insert(blacklistRank).values({ userId: need(input.userId, "Utilisateur"), addedBy: session.userId }).onConflictDoNothing().run();
        else d.delete(blacklistRank).where(eq(blacklistRank.userId, need(input.userId, "Utilisateur"))).run();
        break;
      }
      case "perm": {
        if (input.op === "clear") d.delete(permRoles).where(eq(permRoles.guildId, guildId)).run();
        else {
          const roleId = need(input.roleId, "Rôle");
          const perm = need(input.perm, "Permission");
          if (input.op === "add") d.insert(permRoles).values({ guildId, roleId, perm }).onConflictDoNothing().run();
          else d.delete(permRoles).where(and(eq(permRoles.guildId, guildId), eq(permRoles.roleId, roleId), eq(permRoles.perm, perm))).run();
        }
        break;
      }
      case "public": {
        if (input.op === "clear") d.delete(publicChannels).where(eq(publicChannels.guildId, guildId)).run();
        else if (input.op === "add") d.insert(publicChannels).values({ guildId, channelId: need(input.channelId, "Salon") }).onConflictDoNothing().run();
        else d.delete(publicChannels).where(and(eq(publicChannels.guildId, guildId), eq(publicChannels.channelId, need(input.channelId, "Salon")))).run();
        break;
      }
    }
    const live = await reloadPerms();
    audit(session.userId, guildId, `list:${input.list}:${input.op}`, input as Record<string, unknown>, ip);
    return json({ ok: true, live });
  });
}
