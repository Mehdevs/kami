import { PermLevel, renderTemplate } from "@kami/core";
import { customCommands } from "@kami/core/db";
import type { Message } from "discord.js";
import { and, eq } from "drizzle-orm";
import type { Kami } from "../../framework/kami";
import type { Command } from "../../framework/types";
import { chunkText } from "../../framework/util";

const NAME_RE = /^[a-z0-9_-]{1,32}$/;
const cache = new Map<string, Map<string, string>>();

function guildMap(kami: Kami, guildId: string): Map<string, string> {
  let map = cache.get(guildId);
  if (!map) {
    map = new Map(kami.db.select().from(customCommands).where(eq(customCommands.guildId, guildId)).all().map((r) => [r.name, r.response]));
    cache.set(guildId, map);
  }
  return map;
}

export function renderCustom(response: string, message: Message<true>): string {
  return renderTemplate(response, {
    user: message.author.username,
    "user.mention": `<@${message.author.id}>`,
    "user.tag": message.author.tag,
    "user.id": message.author.id,
    server: message.guild.name,
    memberCount: message.guild.memberCount,
  });
}

export function registerCustomHook(kami: Kami): void {
  kami.unknownCommandHooks.push(async (message, name) => {
    const response = guildMap(kami, message.guildId).get(name);
    if (response === undefined) return false;
    const member = message.member ?? (await message.guild.members.fetch(message.author.id).catch(() => null));
    if (!member) return true;
    if (kami.perms.levelOf(member) < PermLevel.Mods && !kami.perms.isPublicChannel(message.guildId, message.channelId)) return true;
    await message.channel.send({ content: renderCustom(response, message).slice(0, 2000), allowedMentions: { parse: ["users"] } }).catch(() => {});
    return true;
  });
}

export function customCommand(): Command {
  return {
    name: "custom",
    description: "Commandes personnalisées (réponse texte avec variables)",
    category: "bot",
    level: PermLevel.BotOwner,
    slash: { group: "util" },
    defaultSubcommand: "list",
    subcommands: [
      {
        name: "add",
        description: "Crée ou remplace une commande personnalisée",
        options: [
          { name: "nom", description: "Nom de la commande (a-z, 0-9, - et _)", type: "string", required: true },
          { name: "reponse", description: "Réponse ({user} {user.mention} {server} {memberCount})", type: "string", required: true, rest: true },
        ],
        async run(ctx) {
          const name = ctx.string("nom")!.toLowerCase();
          if (!NAME_RE.test(name)) return ctx.error("Nom invalide : 1 à 32 caractères parmi `a-z 0-9 - _`.");
          if (ctx.kami.registry.get(name)) return ctx.error(`\`${name}\` est déjà une commande ou un alias du bot.`);
          const response = ctx.string("reponse")!.slice(0, 2000);
          ctx.kami.db
            .insert(customCommands)
            .values({ guildId: ctx.guild.id, name, response, createdBy: ctx.user.id })
            .onConflictDoUpdate({ target: [customCommands.guildId, customCommands.name], set: { response, createdBy: ctx.user.id } })
            .run();
          guildMap(ctx.kami, ctx.guild.id).set(name, response);
          return ctx.success(`Commande \`${ctx.prefix}${name}\` enregistrée.`);
        },
      },
      {
        name: "remove",
        aliases: ["del", "delete"],
        description: "Supprime une commande personnalisée",
        options: [{ name: "nom", description: "Nom de la commande", type: "string", required: true }],
        async run(ctx) {
          const name = ctx.string("nom")!.toLowerCase();
          if (!guildMap(ctx.kami, ctx.guild.id).has(name)) return ctx.error(`Aucune commande personnalisée \`${name}\`.`);
          ctx.kami.db.delete(customCommands).where(and(eq(customCommands.guildId, ctx.guild.id), eq(customCommands.name, name))).run();
          guildMap(ctx.kami, ctx.guild.id).delete(name);
          return ctx.success(`Commande \`${name}\` supprimée.`);
        },
      },
      {
        name: "list",
        description: "Liste les commandes personnalisées",
        async run(ctx) {
          const entries = [...guildMap(ctx.kami, ctx.guild.id)].sort(([a], [b]) => a.localeCompare(b));
          const lines = entries.map(([n, r]) => `**\`${ctx.prefix}${n}\`**\n-# ${r.replace(/\n/g, " ").slice(0, 90)}`);
          return ctx.cards({
            icon: "wrench",
            eyebrow: `${entries.length} commande${entries.length > 1 ? "s" : ""} personnalisée${entries.length > 1 ? "s" : ""}`,
            title: "Commandes personnalisées",
            description: `Variables : \`{user}\` \`{user.mention}\` \`{server}\` \`{memberCount}\``,
            body: [chunkText(lines, 3500)[0] ?? `*Aucune. Crée-en une avec \`${ctx.prefix}custom add <nom> <réponse>\`.*`],
          });
        },
      },
    ],
  };
}
