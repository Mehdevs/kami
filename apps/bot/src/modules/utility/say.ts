import { PermLevel } from "@kami/core";
import type { MessageMentionTypes } from "discord.js";
import type { Command } from "../../framework/types";

export function sayCommand(): Command {
  return {
    name: "say",
    description: "Fait parler le bot dans le salon",
    category: "gestion",
    level: PermLevel.Admin,
    slash: { group: "util" },
    options: [{ name: "message", description: "Texte à envoyer", type: "string", required: true, rest: true }],
    async run(ctx) {
      const content = ctx.string("message")!.slice(0, 2000);
      const parse: MessageMentionTypes[] = ctx.level >= PermLevel.BotOwner ? ["users", "roles", "everyone"] : ["users", "roles"];
      if (!("send" in ctx.channel)) return ctx.error("Impossible d'écrire dans ce salon.");
      const files = ctx.message ? [...ctx.message.attachments.values()].map((a) => a.url) : [];
      await ctx.channel.send({ content, files, allowedMentions: { parse } });
      if (ctx.message) await ctx.message.delete().catch(() => {});
      else await ctx.success("Message envoyé.", true);
    },
  };
}
