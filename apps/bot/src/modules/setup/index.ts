import { LOG_CATEGORIES, PERM_LABELS, PermLevel } from "@kami/core";
import {
  ActionRowBuilder,
  AuditLogEvent,
  type AttachmentBuilder,
  ButtonBuilder,
  type ButtonInteraction,
  ButtonStyle,
  type ContainerBuilder,
  Events,
  type Guild,
  MessageFlags,
} from "discord.js";
import { cid } from "../../framework/components";
import type { Kami } from "../../framework/kami";
import type { Command, KamiModule } from "../../framework/types";
import { art } from "../../ui/assets";
import { icon, iconEmoji, type IconName } from "../../ui/icons";
import { card, note, type Row, text, v2 } from "../../ui/v2";
import { previewSetup, runSetup, type SetupReport } from "./setup";
import { chunkText, findSendable } from "./util";

function previewCard(kami: Kami, guild: Guild, rows: Row[]): { view: ContainerBuilder; files: AttachmentBuilder[] } {
  const p = previewSetup(kami, guild);
  const banner = art("hub");
  const list = (items: string[], iconName: IconName, empty: string) => (items.length ? chunkText(items.map((l) => `${icon(iconName)} ${l}`), 1500)[0]! : `-# ${empty}`);
  const view = card({
    accent: p.warnings.length ? "warn" : "kami",
    banner: banner.url,
    eyebrow: "Setup automatique",
    title: "Fucord prépare le serveur",
    description: "J'ai analysé le serveur. Voici ce que je vais faire — les réglages déjà renseignés ne sont jamais écrasés.",
    body: [
      `**Détecté · ${p.found.length}**\n${list(p.found, "eye", "Rien de reconnu")}`,
      `**Sera créé · ${p.toCreate.length}**\n${list(p.toCreate, "plus", "Rien à créer")}`,
      `**Sera configuré**\n${icon("settings")} Bienvenue, départs, invitations, niveaux, vocaux temporaires et logs à partir de ce qui est détecté\n${icon("shield")} Anti-raid en niveau **on**`,
      ...(p.warnings.length ? [`**Attention**\n${p.warnings.map((w) => `${icon("warn")} ${w}`).join("\n")}`] : []),
    ],
    rows,
    footer: kami.settings.section(guild.id, "general").footer,
  });
  return { view, files: banner.files };
}

function buttons(force: boolean, userId: string): Row {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(cid("setup", "apply", force ? 1 : 0, userId)).setLabel(force ? "Tout reconfigurer" : "Appliquer").setEmoji(iconEmoji("ok")).setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(cid("setup", "cancel", 0, userId)).setLabel("Annuler").setEmoji(iconEmoji("no")).setStyle(ButtonStyle.Secondary),
  ) as Row;
}

function reportCard(kami: Kami, guild: Guild, report: SetupReport): ContainerBuilder {
  const section = (title: string, lines: string[], iconName: IconName) =>
    lines.length ? [`**${title} · ${lines.length}**\n${chunkText(lines.map((l) => `${icon(iconName)} ${l}`), 1500)[0]}`] : [];
  const nothing = !report.created.length && !report.configured.length;
  return card({
    accent: report.skipped.length && nothing ? "warn" : "success",
    icon: "verified",
    eyebrow: "Setup terminé",
    title: nothing ? "Tout était déjà en place" : "Le serveur est prêt",
    description: nothing ? "Aucune modification n'était nécessaire." : `${report.created.length} création(s) · ${report.configured.length} réglage(s)`,
    body: [...section("Créé", report.created, "plus"), ...section("Configuré", report.configured, "settings"), ...section("Non fait", report.skipped, "warn")],
    footer: "Tout reste modifiable depuis le dashboard ou les commandes du bot",
    timestamp: true,
  });
}

function setupCommand(): Command {
  return {
    name: "setup",
    aliases: ["autosetup", "install"],
    description: "Analyse le serveur, crée ce qui manque et configure Fucord automatiquement",
    category: "bot",
    level: PermLevel.BotOwner,
    options: [{ name: "force", description: "Écraser aussi les réglages déjà renseignés", type: "boolean" }],
    async run(ctx) {
      const force = ctx.boolean("force") ?? false;
      const { view, files } = previewCard(ctx.kami, ctx.guild, [buttons(force, ctx.user.id)]);
      return ctx.reply({ components: [view], files });
    },
  };
}

function configCommand(): Command {
  return {
    name: "config",
    aliases: ["configuration"],
    description: "Résumé de la configuration de Fucord sur ce serveur",
    category: "bot",
    level: PermLevel.Admin,
    slash: { group: "bot" },
    async run(ctx) {
      const s = ctx.settings;
      const ch = (id: string | null) => (id ? `<#${id}>` : "*non défini*");
      const role = (id: string | null) => (id ? `<@&${id}>` : "*non défini*");
      const ok = (v: boolean) => icon(v ? "ok" : "no");
      const logCount = LOG_CATEGORIES.filter((c) => s.logs.channels[c]).length;
      const perms = ctx.kami.perms.permRolesOf(ctx.guild.id);
      const line = (v: boolean, name: string, detail: string) => `${ok(v)} **${name}**\n-# ${detail}`;
      return ctx.cards({
        accent: "kami",
        icon: "settings",
        eyebrow: "Configuration",
        title: ctx.guild.name,
        description: `Préfixe \`${s.general.prefix}\` · ${perms.length ? perms.map((p) => `${role(p.roleId)} **${p.perm}**`).join(" · ") : "aucun rôle avec des permissions bot"}`,
        thumbnail: ctx.guild.iconURL({ size: 256 }) ?? undefined,
        body: [
          [
            `${icon("shield")} **Sécurité**`,
            line(s.antiraid.level !== "off", "Anti-raid", `niveau ${s.antiraid.level} · mode raid ${s.antiraid.raidmode ? "**actif**" : "inactif"}`),
            line(logCount > 0, "Logs", `${logCount} / ${LOG_CATEGORIES.length} catégories avec un salon`),
          ].join("\n"),
          [
            `${icon("party")} **Communauté**`,
            line(s.welcome.enabled, "Bienvenue", s.welcome.enabled ? ch(s.welcome.channelId) : "désactivé"),
            line(s.leave.enabled, "Départs", s.leave.enabled ? ch(s.leave.channelId) : "désactivé"),
            line(s.levels.enabled, "Niveaux", s.levels.enabled ? "actifs" : "désactivés"),
            line(s.tempvoc.enabled, "Vocaux temporaires", s.tempvoc.enabled ? ch(s.tempvoc.hubChannelId) : "désactivés"),
          ].join("\n"),
        ],
        footer: `Ton rang : ${PERM_LABELS[ctx.level]} · ${ctx.prefix}setup pour tout configurer automatiquement`,
      });
    },
  };
}

async function onSetupButton(interaction: ButtonInteraction<"cached">, args: string[], kami: Kami): Promise<void> {
  const [action, force, ownerId] = args;
  const level = kami.perms.levelOf(interaction.member);
  const deny = (msg: string) => interaction.reply({ ...v2(note("error", msg)), flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral });
  if (interaction.user.id !== ownerId && level < PermLevel.BotOwner) {
    await deny("Seul un owner du bot peut lancer le setup.");
    return;
  }
  if (level < PermLevel.BotOwner) {
    await deny("Il faut être owner du bot.");
    return;
  }
  if (action === "cancel") {
    await interaction.update({ ...v2(note("info", `Setup annulé. Relance-le avec \`+setup\` quand tu veux.`)), attachments: [] });
    return;
  }
  await interaction.update({ ...v2(card({ accent: "info", icon: "refresh", eyebrow: "Setup", title: "Préparation du serveur…", description: "Détection, création des salons et configuration en cours." })), attachments: [] });
  const report = await runSetup(kami, interaction.guild, { force: force === "1", create: true, actorId: interaction.user.id });
  await interaction.editReply(v2(reportCard(kami, interaction.guild, report)));
}

async function onJoin(kami: Kami, guild: Guild): Promise<void> {
  await runSetup(kami, guild, { force: false, create: false, actorId: kami.client.user!.id });
  const entry = await guild
    .fetchAuditLogs({ type: AuditLogEvent.BotAdd, limit: 5 })
    .then((logs) => logs.entries.find((e) => e.targetId === kami.client.user!.id))
    .catch(() => null);
  const inviterId = entry?.executorId ?? guild.ownerId;
  const channel = findSendable(guild, kami);
  if (!channel) return;
  const { view, files } = previewCard(kami, guild, [buttons(false, inviterId)]);
  await channel.send({
    ...v2(text(`<@${inviterId}> Merci de m'avoir invité. J'ai déjà repéré la structure du serveur : valide le setup pour que je crée ce qui manque.`), view),
    files,
    allowedMentions: { users: [inviterId] },
  });
}

export const setupModule: KamiModule = {
  name: "setup",
  commands: [setupCommand(), configCommand()],
  setup(kami) {
    kami.components.register("setup", (i, args) => onSetupButton(i as ButtonInteraction<"cached">, args, kami));
    kami.client.on(Events.GuildCreate, (guild) => {
      void onJoin(kami, guild).catch((err) => kami.log.warn({ err, guildId: guild.id }, "Setup automatique impossible"));
    });
    kami.actions.register("setup.run", async ({ guild, input, actorId }) => runSetup(kami, guild, { force: input.force, create: input.create, actorId }));
  },
};
