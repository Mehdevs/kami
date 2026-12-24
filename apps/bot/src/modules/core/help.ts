import { PERM_LABELS, PermLevel } from "@kami/core";
import {
  ActionRowBuilder,
  type AttachmentBuilder,
  type GuildMember,
  MessageFlags,
  StringSelectMenuBuilder,
  type StringSelectMenuInteraction,
} from "discord.js";
import { usageOf } from "../../framework/args";
import { cid } from "../../framework/components";
import type { Kami } from "../../framework/kami";
import { CATEGORY_LABELS, type Command, type CommandCategory } from "../../framework/types";
import { chunkText } from "../../framework/util";
import { art } from "../../ui/assets";
import { icon, iconEmoji, type IconName } from "../../ui/icons";
import { card, type TopLevel } from "../../ui/v2";

const CATEGORY_META: Record<CommandCategory, { icon: IconName; label: string; blurb: string }> = {
  utilitaire: { icon: "wrench", label: "Utilitaire", blurb: "Infos, snipe, calculs, embeds" },
  moderation: { icon: "gavel", label: "Modération", blurb: "Sanctions, warns, salons" },
  gestion: { icon: "settings", label: "Gestion", blurb: "Permissions, rôles, salons publics" },
  antiraid: { icon: "shield", label: "Anti-raid", blurb: "Protections, whitelist, blacklist" },
  logs: { icon: "scroll", label: "Logs", blurb: "Journal détaillé du serveur" },
  communaute: { icon: "party", label: "Communauté", blurb: "Niveaux, giveaways, rolemenus" },
  bot: { icon: "sparkles", label: "Bot", blurb: "Configuration et profil de Fucord" },
};

function visible(kami: Kami, member: GuildMember, command: Command): boolean {
  const level = kami.perms.levelOf(member);
  const minSub = command.subcommands?.length ? Math.min(...command.subcommands.map((s) => s.level ?? command.level)) : command.level;
  if (level >= minSub) return true;
  return command.flag === "giveaway" && kami.perms.rolePermsOf(member).includes("giveaway");
}

function entries(kami: Kami, member: GuildMember, command: Command, prefix: string): string[] {
  const level = kami.perms.levelOf(member);
  if (command.subcommands?.length) {
    const subs = command.subcommands.filter((s) => level >= (s.level ?? command.level) || command.flag === "giveaway");
    return [
      `**\`${prefix}${command.name}\`** — ${command.description}\n-# ${subs.map((s) => `\`${usageOf("", s.name, s.options)}\``).join(" · ")}`,
    ];
  }
  const usage = usageOf(prefix, command.name, command.options);
  return [`**\`${prefix}${command.name}\`** — ${command.description}${usage !== `${prefix}${command.name}` ? `\n-# \`${usage}\`` : ""}`];
}

export function helpCategories(kami: Kami, member: GuildMember): CommandCategory[] {
  const cats = new Set<CommandCategory>();
  for (const cmd of kami.registry.all()) if (visible(kami, member, cmd)) cats.add(cmd.category);
  return (Object.keys(CATEGORY_LABELS) as CommandCategory[]).filter((c) => cats.has(c));
}

function menu(kami: Kami, member: GuildMember, current: CommandCategory | "home"): ActionRowBuilder<StringSelectMenuBuilder> {
  const select = new StringSelectMenuBuilder()
    .setCustomId(cid("help", member.id))
    .setPlaceholder("Choisir une catégorie…")
    .addOptions(
      { label: "Accueil", value: "home", emoji: iconEmoji("door"), default: current === "home", description: "Vue d'ensemble de Fucord" },
      ...helpCategories(kami, member).map((c) => ({
        label: CATEGORY_META[c].label,
        value: c,
        emoji: iconEmoji(CATEGORY_META[c].icon),
        description: CATEGORY_META[c].blurb,
        default: c === current,
      })),
    );
  return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select);
}

export interface HelpView {
  components: TopLevel[];
  files: AttachmentBuilder[];
}

export function helpPage(kami: Kami, member: GuildMember, page: CommandCategory | "home"): HelpView {
  const settings = kami.settings.section(member.guild.id, "general");
  const level = kami.perms.levelOf(member);
  const footer = `Ton rang : ${PERM_LABELS[level]} · Préfixe ${settings.prefix} · Toutes les commandes existent aussi en /`;
  if (page === "home") {
    const banner = art("hub");
    const cats = helpCategories(kami, member);
    const count = (c: CommandCategory) => kami.registry.all().filter((cmd) => cmd.category === c && visible(kami, member, cmd)).length;
    return {
      files: banner.files,
      components: [
        card({
          banner: banner.url,
          eyebrow: "Fucord · support & communauté",
          title: "Bienvenue sur Fucord",
          description:
            "Fucord veille sur le serveur : sécurité, modération, logs, communauté et outils pratiques.\nChoisis une catégorie dans le menu ci-dessous.",
          body: [cats.map((c) => `${icon(CATEGORY_META[c].icon)} **${CATEGORY_META[c].label}** · ${count(c)} commande${count(c) > 1 ? "s" : ""}\n-# ${CATEGORY_META[c].blurb}`).join("\n")],
          rows: [menu(kami, member, "home")],
          footer,
        }),
      ],
    };
  }
  const cmds = kami.registry
    .all()
    .filter((c) => c.category === page && visible(kami, member, c))
    .sort((a, b) => a.name.localeCompare(b.name));
  const pages = chunkText(cmds.flatMap((c) => entries(kami, member, c, settings.prefix)), 3200);
  const meta = CATEGORY_META[page];
  return {
    files: [],
    components: [
      card({
        icon: meta.icon,
        eyebrow: `Aide · ${cmds.length} commande${cmds.length > 1 ? "s" : ""}`,
        title: meta.label,
        description: "*`<…>` obligatoire · `[…]` facultatif*",
        body: [pages[0] ?? "Aucune commande."],
        rows: [menu(kami, member, page)],
        footer,
      }),
    ],
  };
}

export function helpCommand(): Command {
  return {
    name: "help",
    aliases: ["aide", "h"],
    description: "Affiche les commandes disponibles selon tes permissions",
    category: "utilitaire",
    level: PermLevel.Public,
    options: [{ name: "commande", description: "Commande à détailler", type: "string" }],
    async run(ctx) {
      const name = ctx.string("commande");
      if (name) {
        const cmd = ctx.kami.registry.get(name);
        if (!cmd || !visible(ctx.kami, ctx.member, cmd)) return ctx.error(`Commande inconnue : \`${name}\``);
        const meta = CATEGORY_META[cmd.category];
        return ctx.cards({
          icon: meta.icon,
          eyebrow: meta.label,
          title: `${ctx.prefix}${cmd.name}`,
          description: cmd.description,
          body: [entries(ctx.kami, ctx.member, cmd, ctx.prefix).join("\n")],
          fields: [
            { name: "Permission", value: PERM_LABELS[cmd.level], inline: true },
            { name: "Alias", value: cmd.aliases?.map((a) => `\`${a}\``).join(", ") || "—", inline: true },
            { name: "Slash", value: cmd.slash === false ? "Non" : `\`/${cmd.slash?.group ? `${cmd.slash.group} ` : ""}${cmd.name}\``, inline: true },
          ],
        });
      }
      const view = helpPage(ctx.kami, ctx.member, "home");
      return ctx.reply({ components: view.components, files: view.files, ephemeral: true });
    },
  };
}

export async function onHelpSelect(interaction: StringSelectMenuInteraction<"cached">, args: string[], kami: Kami): Promise<void> {
  const value = (interaction.values[0] ?? "home") as CommandCategory | "home";
  const view = helpPage(kami, interaction.member, value);
  if (interaction.user.id !== args[0]) {
    await interaction.reply({ components: view.components, files: view.files, flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral });
    return;
  }
  await interaction.update({ components: view.components, files: view.files, attachments: [], flags: MessageFlags.IsComponentsV2 });
}
