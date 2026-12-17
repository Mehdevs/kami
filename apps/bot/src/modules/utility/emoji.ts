import { PermLevel } from "@kami/core";
import type { Guild, GuildEmoji } from "discord.js";
import type { Command } from "../../framework/types";

export interface ParsedEmoji {
  id: string;
  name: string;
  animated: boolean;
}

const CUSTOM_RE = /^<(a?):([\w~]{2,32}):(\d{15,22})>$/;
const NAME_RE = /^\w{2,32}$/;

export function parseCustomEmoji(input: string): ParsedEmoji | null {
  const m = input.trim().match(CUSTOM_RE);
  if (!m) return null;
  return { animated: m[1] === "a", name: m[2]!.replace(/~\d+$/, ""), id: m[3]! };
}

export function emojiCdnUrl(id: string, animated: boolean): string {
  return `https://cdn.discordapp.com/emojis/${id}.${animated ? "gif" : "png"}?size=128&quality=lossless`;
}

export function isImageUrl(input: string): boolean {
  try {
    const u = new URL(input);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

export function sanitizeEmojiName(raw: string): string | null {
  const name = raw.trim().replace(/^:|:$/g, "").replace(/[^\w]/g, "_").slice(0, 32);
  return NAME_RE.test(name) ? name : null;
}

export interface EmojiSource {
  url: string;
  name: string | null;
}

/** Résout l'entrée de `emoji add` : emoji personnalisé (même d'un autre serveur), ID brut ou URL d'image. */
export function resolveEmojiSource(input: string, explicitName: string | null): EmojiSource | null {
  const custom = parseCustomEmoji(input);
  if (custom) return { url: emojiCdnUrl(custom.id, custom.animated), name: sanitizeEmojiName(explicitName ?? custom.name) };
  if (/^\d{15,22}$/.test(input.trim())) return { url: emojiCdnUrl(input.trim(), false), name: explicitName ? sanitizeEmojiName(explicitName) : null };
  if (isImageUrl(input.trim())) return { url: input.trim(), name: explicitName ? sanitizeEmojiName(explicitName) : null };
  return null;
}

export function findGuildEmoji(guild: Guild, input: string): GuildEmoji | null {
  const custom = parseCustomEmoji(input);
  const raw = input.trim().replace(/^:|:$/g, "");
  const id = custom?.id ?? (/^\d{15,22}$/.test(raw) ? raw : null);
  if (id) return guild.emojis.cache.get(id) ?? null;
  return guild.emojis.cache.find((e) => e.name?.toLowerCase() === raw.toLowerCase()) ?? null;
}

export function emojiCommand(): Command {
  return {
    name: "emoji",
    aliases: ["emote"],
    description: "Ajoute ou supprime un emoji du serveur",
    category: "gestion",
    level: PermLevel.Owner,
    slash: { group: "util" },
    subcommands: [
      {
        name: "add",
        description: "Ajoute un emoji (emoji d'un autre serveur, ID ou URL d'image)",
        options: [
          { name: "emoji", description: "Emoji <:nom:id>, ID ou URL d'image", type: "string", required: true },
          { name: "nom", description: "Nom de l'emoji (2 à 32 caractères)", type: "string" },
        ],
        async run(ctx) {
          if (!ctx.guild.members.me?.permissions.has("ManageGuildExpressions")) return ctx.error("Il me manque la permission **Gérer les expressions**.");
          const source = resolveEmojiSource(ctx.string("emoji")!, ctx.string("nom"));
          if (!source) return ctx.error("Entrée invalide : donne un emoji personnalisé `<:nom:id>`, un ID ou une URL d'image.");
          if (!source.name) return ctx.error("Précise un nom valide (2 à 32 caractères : lettres, chiffres, `_`).");
          await ctx.defer();
          try {
            const emoji = await ctx.guild.emojis.create({ attachment: source.url, name: source.name, reason: `Ajouté par ${ctx.user.tag}` });
            return ctx.cards({
              accent: "success",
              icon: "sparkles",
              eyebrow: "Emoji ajouté",
              title: `:${emoji.name}:`,
              description: `${emoji} est disponible sur le serveur${emoji.animated ? " (animé)" : ""}.`,
              thumbnail: emoji.imageURL({ size: 128 }),
              fields: [{ name: "Identifiant", value: `\`${emoji.id}\``, inline: true }, { name: "Syntaxe", value: `\`${emoji.toString()}\``, inline: true }],
            });
          } catch (err) {
            return ctx.error(`Impossible d'ajouter l'emoji : ${err instanceof Error ? err.message : String(err)}`.slice(0, 300));
          }
        },
      },
      {
        name: "remove",
        aliases: ["del", "delete"],
        description: "Supprime un emoji du serveur",
        options: [{ name: "emoji", description: "Emoji, ID ou nom", type: "string", required: true }],
        async run(ctx) {
          const emoji = findGuildEmoji(ctx.guild, ctx.string("emoji")!);
          if (!emoji) return ctx.error("Emoji introuvable sur ce serveur.");
          const name = emoji.name;
          await emoji.delete(`Supprimé par ${ctx.user.tag}`);
          return ctx.success(`Emoji \`:${name}:\` supprimé.`);
        },
      },
    ],
  };
}
