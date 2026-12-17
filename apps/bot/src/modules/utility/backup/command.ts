import { formatBytes, formatDuration, PermLevel } from "@kami/core";
import {
  ActionRowBuilder,
  ButtonBuilder,
  type ButtonInteraction,
  ButtonStyle,
  type ContainerBuilder,
  type Guild,
  type Message,
  MessageFlags,
} from "discord.js";
import { cid } from "../../../framework/components";
import type { Kami } from "../../../framework/kami";
import type { Command } from "../../../framework/types";
import { chunkText, safeDm, ts } from "../../../framework/util";
import { icon, iconEmoji } from "../../../ui/icons";
import { bar, card, note, toV2 } from "../../../ui/v2";
import { backupSummary } from "./format";
import {
  createBackup,
  deleteBackup,
  findBackup,
  firstTextChannel,
  isLoading,
  listBackups,
  loadBackup,
  type LoadReport,
  readBackup,
} from "./service";

/** Extrait « Salons : 12/40 » → 0.3 pour la barre de progression. */
export function progressRatio(text: string): number | null {
  const m = text.match(/(\d+)\s*\/\s*(\d+)/);
  if (!m) return null;
  const total = Number(m[2]);
  return total > 0 ? Number(m[1]) / total : null;
}

function progressCard(backupId: string, name: string, step: string, startedAt: number): ContainerBuilder {
  const ratio = progressRatio(step);
  return card({
    accent: "warn",
    icon: "refresh",
    eyebrow: "Restauration en cours",
    title: name,
    description: `Backup \`${backupId}\` · démarrée ${ts(startedAt, "R")}`,
    body: [`-# ÉTAPE\n${step}${ratio !== null ? `\n\`${bar(ratio, 18)}\` ${Math.round(ratio * 100)} %` : ""}`],
    footer: "Ne modifie pas le serveur pendant la restauration",
  });
}

function reportCard(name: string, report: LoadReport, keptChannel: boolean): ContainerBuilder {
  const ok = report.failures.length === 0;
  const body: string[] = [];
  if (keptChannel) body.push("-# Le salon où la restauration a été lancée a été conservé.");
  if (report.failures.length) {
    const lines = report.failures.slice(0, 15).map((f) => `• ${f}`);
    if (report.failures.length > 15) lines.push(`… et ${report.failures.length - 15} autre(s).`);
    body.push(`-# ${report.failures.length} ÉCHEC(S)\n${lines.join("\n")}`);
  }
  return card({
    accent: ok ? "success" : "warn",
    icon: ok ? "ok" : "warn",
    eyebrow: "Restauration terminée",
    title: name,
    description: `Durée : **${formatDuration(report.durationMs)}**`,
    fields: [
      { name: "Rôles créés", value: `${report.roles}`, inline: true },
      { name: "Salons créés", value: `${report.channels}`, inline: true },
      { name: "Emojis créés", value: `${report.emojis}`, inline: true },
      ...(report.deleted ? [{ name: "Éléments supprimés", value: `${report.deleted}`, inline: true }] : []),
    ],
    body,
    timestamp: true,
  });
}

async function postReport(kami: Kami, guild: Guild, status: Message | null, view: ContainerBuilder, userId: string): Promise<void> {
  const payload = toV2({ components: [view] });
  const edited = status ? await status.edit(payload).then(() => true).catch(() => false) : false;
  if (!edited) {
    const ch = firstTextChannel(guild);
    if (ch?.isTextBased() && "send" in ch) await ch.send(payload).catch(() => {});
  }
  const user = await kami.client.users.fetch(userId).catch(() => null);
  if (user) await safeDm(user, payload);
}

export async function runLoad(kami: Kami, guild: Guild, backupId: string, deleteExisting: boolean, actorId: string, status: Message | null): Promise<LoadReport> {
  const row = findBackup(kami, backupId);
  if (!row) throw new Error(`Backup \`${backupId}\` introuvable.`);
  const data = await readBackup(row.filePath);
  const startedAt = Date.now();
  let last = 0;
  const report = await loadBackup(guild, data, {
    deleteExisting,
    keepChannelId: status?.channelId ?? null,
    onProgress: (step) => {
      if (!status || Date.now() - last < 2500) return;
      last = Date.now();
      void status.edit(toV2({ components: [progressCard(row.id, row.name, step, startedAt)] })).catch(() => {});
    },
  });
  await kami.logger.log({
    guildId: guild.id,
    category: "server",
    event: "backup_load",
    summary: `Backup \`${row.id}\` restaurée par <@${actorId}> : ${report.roles} rôle(s), ${report.channels} salon(s), ${report.emojis} emoji(s), ${report.failures.length} échec(s).`,
    actorId: /^\d+$/.test(actorId) ? actorId : null,
    data: { id: row.id, deleteExisting, failures: report.failures.slice(0, 50) },
  });
  await postReport(kami, guild, status, reportCard(row.name, report, deleteExisting && !!status), actorId);
  return report;
}

export function backupCommand(): Command {
  return {
    name: "backup",
    description: "Sauvegarde et restauration du serveur ou de ses emojis",
    category: "bot",
    level: PermLevel.BotOwner,
    defaultSubcommand: "list",
    subcommands: [
      {
        name: "create",
        description: "Crée une backup du serveur ou de ses emojis",
        options: [
          { name: "type", description: "Type de backup", type: "string", required: true, choices: [{ name: "Serveur", value: "server" }, { name: "Emojis", value: "emoji" }] },
          { name: "nom", description: "Nom de la backup", type: "string", rest: true },
        ],
        async run(ctx) {
          const kind = ctx.string("type") as "server" | "emoji";
          const name = (ctx.string("nom") ?? `${kind === "server" ? "Serveur" : "Emojis"} ${new Date().toLocaleDateString("fr-FR")}`).slice(0, 100);
          await ctx.defer();
          const b = await createBackup(ctx.kami, ctx.guild, kind, name, ctx.user.id);
          return ctx.cards({
            accent: "success",
            icon: "database",
            eyebrow: "Backup créée",
            title: b.name,
            description: b.summary,
            fields: [
              { name: "Identifiant", value: `\`${b.id}\``, inline: true },
              { name: "Type", value: kind === "server" ? "Serveur" : "Emojis", inline: true },
              { name: "Taille", value: formatBytes(b.sizeBytes), inline: true },
              { name: "Restaurer", value: `\`${ctx.prefix}backup load ${b.id}\`` },
            ],
          });
        },
      },
      {
        name: "list",
        description: "Liste les backups de ce serveur",
        async run(ctx) {
          const rows = listBackups(ctx.kami, ctx.guild.id);
          const lines = rows.map(
            (r) => `${icon(r.kind === "server" ? "server" : "sparkles")} **${r.name}** · \`${r.id}\`\n-# ${r.kind === "server" ? "Serveur" : "Emojis"} · ${formatBytes(r.sizeBytes)} · ${ts(r.createdAt, "R")}`,
          );
          return ctx.cards({
            icon: "database",
            eyebrow: `${rows.length} backup${rows.length > 1 ? "s" : ""}`,
            title: "Sauvegardes du serveur",
            body: [chunkText(lines, 3500)[0] ?? `*Aucune backup. Crée-en une avec \`${ctx.prefix}backup create server\`.*`],
          });
        },
      },
      {
        name: "info",
        description: "Détail d'une backup",
        options: [{ name: "id", description: "Identifiant de la backup", type: "string", required: true }],
        async run(ctx) {
          const row = findBackup(ctx.kami, ctx.string("id")!);
          if (!row) return ctx.error("Backup introuvable.");
          const data = await readBackup(row.filePath);
          return ctx.cards({
            icon: "database",
            eyebrow: "Backup",
            title: row.name,
            description: backupSummary(data) || undefined,
            fields: [
              { name: "Identifiant", value: `\`${row.id}\``, inline: true },
              { name: "Type", value: row.kind === "server" ? "Serveur" : "Emojis", inline: true },
              { name: "Taille", value: formatBytes(row.sizeBytes), inline: true },
              { name: "Créée", value: `${ts(row.createdAt, "D")} par <@${row.createdBy}>` },
              { name: "Serveur d'origine", value: `${data.source.guildName} · \`${data.source.guildId}\`` },
              ...(data.roles.length ? [{ name: `Rôles · ${data.roles.length}`, value: data.roles.slice(0, 25).map((r) => `\`${r.name}\``).join(" ").slice(0, 1500) }] : []),
            ],
          });
        },
      },
      {
        name: "load",
        description: "Restaure une backup sur ce serveur (confirmation demandée)",
        options: [
          { name: "id", description: "Identifiant de la backup", type: "string", required: true },
          { name: "supprimer", description: "Supprimer d'abord les salons, rôles ou emojis existants", type: "boolean" },
        ],
        async run(ctx) {
          const row = findBackup(ctx.kami, ctx.string("id")!);
          if (!row) return ctx.error("Backup introuvable.");
          if (isLoading(ctx.guild.id)) return ctx.error("Une restauration est déjà en cours sur ce serveur.");
          const del = ctx.boolean("supprimer") ?? false;
          const data = await readBackup(row.filePath);
          const buttons = new ActionRowBuilder<ButtonBuilder>().addComponents(
            new ButtonBuilder().setCustomId(cid("bkp", "ok", row.id, del ? 1 : 0, ctx.user.id)).setLabel("Restaurer").setEmoji(iconEmoji("refresh")).setStyle(ButtonStyle.Danger),
            new ButtonBuilder().setCustomId(cid("bkp", "no", ctx.user.id)).setLabel("Annuler").setEmoji(iconEmoji("no")).setStyle(ButtonStyle.Secondary),
          );
          return ctx.cards({
            accent: del ? "error" : "warn",
            icon: "warn",
            eyebrow: "Confirmation requise",
            title: `Restaurer « ${row.name} » ?`,
            description: `${backupSummary(data)}\n\n${
              del
                ? `${icon("trash")} **Tous les salons (sauf celui-ci), rôles et/ou emojis existants seront supprimés** avant la restauration.`
                : "Les éléments existants sont conservés ; la backup est ajoutée par-dessus."
            }\n-# Action irréversible.`,
            rows: [buttons],
          });
        },
      },
      {
        name: "delete",
        aliases: ["remove", "del"],
        description: "Supprime une backup",
        options: [{ name: "id", description: "Identifiant de la backup", type: "string", required: true }],
        async run(ctx) {
          const id = ctx.string("id")!.trim().toLowerCase();
          if (!(await deleteBackup(ctx.kami, ctx.guild.id, id))) return ctx.error("Backup introuvable sur ce serveur.");
          return ctx.success(`Backup \`${id}\` supprimée.`);
        },
      },
      {
        name: "clear",
        description: "Supprime toutes les backups de ce serveur",
        async run(ctx) {
          const rows = listBackups(ctx.kami, ctx.guild.id);
          for (const r of rows) await deleteBackup(ctx.kami, ctx.guild.id, r.id);
          return ctx.success(`${rows.length} backup(s) supprimée(s).`);
        },
      },
    ],
  };
}

const ephemeral = (kind: "error" | "info", text: string) => ({ components: [note(kind, text)], flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2 });

export async function onBackupButton(interaction: ButtonInteraction<"cached">, args: string[], kami: Kami): Promise<void> {
  const [action, ...rest] = args;
  const ownerId = action === "ok" ? rest[2] : rest[0];
  if (interaction.user.id !== ownerId) {
    await interaction.reply(ephemeral("error", "Seul l'auteur de la commande peut confirmer."));
    return;
  }
  if (kami.perms.levelOf(interaction.member) < PermLevel.BotOwner) {
    await interaction.reply(ephemeral("error", "Permission requise : Owner du bot."));
    return;
  }
  if (action === "no") {
    await interaction.update(toV2({ components: [note("info", "Restauration annulée.")] }));
    return;
  }
  const [backupId, del] = rest;
  if (isLoading(interaction.guildId)) {
    await interaction.reply(ephemeral("error", "Une restauration est déjà en cours."));
    return;
  }
  const row = findBackup(kami, backupId!);
  await interaction.update(toV2({ components: [progressCard(backupId!, row?.name ?? backupId!, "Préparation…", Date.now())] }));
  try {
    await runLoad(kami, interaction.guild, backupId!, del === "1", interaction.user.id, interaction.message);
  } catch (err) {
    await interaction.message
      .edit(toV2({ components: [note("error", `Restauration impossible : ${err instanceof Error ? err.message : String(err)}`.slice(0, 500))] }))
      .catch(() => {});
  }
}

export function registerBackupActions(kami: Kami): void {
  kami.actions.register("backup.create", async ({ guild, input, actorId }) => {
    const name = input.name.slice(0, 100);
    return createBackup(kami, guild, input.kind, name, actorId);
  });
  kami.actions.register("backup.load", async ({ guild, input, actorId }) => {
    const row = findBackup(kami, input.backupId);
    if (!row) throw new Error("Backup introuvable.");
    if (isLoading(guild.id)) throw new Error("Une restauration est déjà en cours sur ce serveur.");
    await readBackup(row.filePath);
    void runLoad(kami, guild, row.id, input.deleteExisting, actorId, null).catch((err) =>
      kami.log.error({ err, guildId: guild.id, backupId: row.id }, "Échec de restauration de backup"),
    );
    return { started: true, id: row.id };
  });
}
