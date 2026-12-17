import { env, safeEqual } from "@kami/core";
import type { ActionName, BotStatus, GuildMeta, GuildSummary, LiveEvent, MemberSummary } from "@kami/core/api";
import { type Guild, ForumChannel } from "discord.js";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { Kami } from "./kami";
import { channelKind, errorMessage, hasDangerous } from "./util";

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage, limit = 2_000_000): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new Error("Corps de requête trop volumineux");
    chunks.push(chunk as Buffer);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  return text ? JSON.parse(text) : {};
}

export function guildSummary(guild: Guild): GuildSummary {
  return { id: guild.id, name: guild.name, icon: guild.iconURL({ size: 128 }), memberCount: guild.memberCount, ownerId: guild.ownerId };
}

export function botStatus(kami: Kami): BotStatus {
  const c = kami.client;
  return {
    online: c.isReady(),
    user: c.user ? { id: c.user.id, tag: c.user.tag, avatar: c.user.displayAvatarURL({ size: 128 }) } : null,
    pingMs: c.ws.ping,
    uptimeMs: c.uptime ?? 0,
    memoryMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
    guilds: c.guilds.cache.map(guildSummary),
    version: kami.version,
    startedAt: kami.startedAt,
  };
}

function guildMeta(guild: Guild): GuildMeta {
  const forumTags: GuildMeta["forumTags"] = {};
  for (const ch of guild.channels.cache.values()) {
    if (ch instanceof ForumChannel) forumTags[ch.id] = ch.availableTags.map((t) => ({ id: t.id, name: t.name }));
  }
  return {
    guild: guildSummary(guild),
    channels: guild.channels.cache
      .map((c) => ({ id: c.id, name: c.name, type: channelKind(c.type), parentId: c.parentId, position: "position" in c ? c.position : 0 }))
      .sort((a, b) => a.position - b.position),
    roles: guild.roles.cache
      .filter((r) => r.id !== guild.id)
      .map((r) => ({ id: r.id, name: r.name, color: r.hexColor, position: r.position, managed: r.managed, permissions: r.permissions.bitfield.toString(), dangerous: hasDangerous(r.permissions) }))
      .sort((a, b) => b.position - a.position),
    emojis: guild.emojis.cache.map((e) => ({ id: e.id, name: e.name ?? "", animated: !!e.animated })),
    forumTags,
  };
}

export function startInternalApi(kami: Kami): Server {
  const secret = env.internalApiSecret;
  if (!secret || secret.length < 24) throw new Error("INTERNAL_API_SECRET manquant ou trop court (24 caractères minimum)");
  const sseClients = new Set<ServerResponse>();

  const onLive = (event: LiveEvent) => {
    const line = `data: ${JSON.stringify(event)}\n\n`;
    for (const res of sseClients) res.write(line);
  };
  kami.bus.on("live", onLive);
  const heartbeat = setInterval(() => {
    for (const res of sseClients) res.write(`: ping\n\n`);
  }, 25_000);

  const server = createServer(async (req, res) => {
    try {
      const auth = req.headers.authorization ?? "";
      if (!safeEqual(auth, `Bearer ${secret}`)) return json(res, 401, { ok: false, error: "Non autorisé" });
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const parts = url.pathname.split("/").filter(Boolean);
      const actorId = String(req.headers["x-kami-actor"] ?? "dashboard");

      if (req.method === "GET" && url.pathname === "/status") return json(res, 200, botStatus(kami));

      if (req.method === "GET" && url.pathname === "/events") {
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
        res.write(`data: ${JSON.stringify({ type: "status", status: botStatus(kami) })}\n\n`);
        sseClients.add(res);
        req.on("close", () => sseClients.delete(res));
        return;
      }

      if (req.method === "POST" && url.pathname === "/perms/reload") {
        kami.perms.reload();
        return json(res, 200, { ok: true });
      }

      if (parts[0] === "users" && parts[1] && req.method === "GET") {
        const user = await kami.client.users.fetch(parts[1]).catch(() => null);
        if (!user) return json(res, 404, { ok: false, error: "Utilisateur introuvable" });
        return json(res, 200, { id: user.id, tag: user.tag, avatar: user.displayAvatarURL({ size: 128 }), bot: user.bot, createdAt: user.createdTimestamp });
      }

      if (parts[0] === "guilds" && parts[1]) {
        const guild = kami.client.guilds.cache.get(parts[1]);
        if (!guild) return json(res, 404, { ok: false, error: "Serveur introuvable (le bot n'y est pas)" });

        if (req.method === "GET" && parts[2] === "meta") return json(res, 200, guildMeta(guild));

        if (req.method === "GET" && parts[2] === "members") {
          const q = url.searchParams.get("q")?.trim() ?? "";
          const found = /^\d{15,22}$/.test(q)
            ? await guild.members.fetch(q).then((m) => [m]).catch(() => [])
            : [...(await guild.members.fetch({ query: q, limit: 25 }).catch(() => new Map())).values()];
          const out: MemberSummary[] = found.map((m) => ({
            id: m.id,
            tag: m.user.tag,
            displayName: m.displayName,
            avatar: m.displayAvatarURL({ size: 64 }),
            bot: m.user.bot,
            roles: m.roles.cache.filter((r: { id: string }) => r.id !== guild.id).map((r: { id: string }) => r.id),
            joinedAt: m.joinedTimestamp,
            createdAt: m.user.createdTimestamp,
          }));
          return json(res, 200, out);
        }

        if (req.method === "POST" && parts[2] === "settings" && parts[3] === "reload") {
          kami.settings.invalidate(guild.id);
          kami.perms.reload();
          return json(res, 200, { ok: true });
        }

        if (req.method === "POST" && parts[2] === "actions" && parts[3]) {
          const name = parts[3];
          if (!kami.actions.has(name)) return json(res, 404, { ok: false, error: `Action inconnue : ${name}` });
          const body = await readBody(req);
          const result = await kami.actions.run(name as ActionName, guild, body, actorId, kami);
          await kami.logger.log({
            guildId: guild.id,
            category: "dashboard",
            event: name,
            summary: `Action dashboard \`${name}\` par <@${actorId}>`,
            actorId: /^\d+$/.test(actorId) ? actorId : null,
            data: { input: body as Record<string, unknown> },
            silent: true,
          });
          return json(res, 200, { ok: true, result });
        }
      }
      return json(res, 404, { ok: false, error: "Route inconnue" });
    } catch (err) {
      kami.log.warn({ err, url: req.url }, "Erreur API interne");
      return json(res, 400, { ok: false, error: errorMessage(err) });
    }
  });

  server.on("close", () => {
    clearInterval(heartbeat);
    kami.bus.off("live", onLive);
  });
  server.listen(env.internalApiPort, "127.0.0.1", () => kami.log.info({ port: env.internalApiPort }, "API interne démarrée (127.0.0.1)"));
  return server;
}
