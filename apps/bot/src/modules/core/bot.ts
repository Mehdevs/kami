import { formatDuration, PermLevel } from "@kami/core";
import { kv } from "@kami/core/db";
import { ActivityType, type Client, type Message, OAuth2Scopes, PermissionFlagsBits, type PresenceStatusData } from "discord.js";
import { eq } from "drizzle-orm";
import type { Kami } from "../../framework/kami";
import type { Command } from "../../framework/types";
import { chunkText } from "../../framework/util";
import { card, toV2 } from "../../ui/v2";

export interface StoredPresence {
  status: "online" | "idle" | "dnd" | "invisible";
  activityType: "playing" | "watching" | "listening" | "competing" | "custom" | "none";
  activityText: string;
}

const ACTIVITY: Record<Exclude<StoredPresence["activityType"], "none">, ActivityType> = {
  playing: ActivityType.Playing,
  watching: ActivityType.Watching,
  listening: ActivityType.Listening,
  competing: ActivityType.Competing,
  custom: ActivityType.Custom,
};

const DEFAULT_PRESENCE: StoredPresence = { status: "online", activityType: "custom", activityText: "Fucord · support & premium" };

export function loadPresence(kami: Kami): StoredPresence {
  const row = kami.db.select().from(kv).where(eq(kv.key, "presence")).get();
  return (row?.value as StoredPresence | undefined) ?? DEFAULT_PRESENCE;
}

export function applyPresence(client: Client, p: StoredPresence): void {
  client.user?.setPresence({
    status: p.status as PresenceStatusData,
    activities: p.activityType === "none" || !p.activityText ? [] : [{ name: p.activityText, type: ACTIVITY[p.activityType], state: p.activityType === "custom" ? p.activityText : undefined }],
  });
}

export function savePresence(kami: Kami, p: StoredPresence): void {
  kami.db.insert(kv).values({ key: "presence", value: p }).onConflictDoUpdate({ target: kv.key, set: { value: p, updatedAt: Date.now() } }).run();
  applyPresence(kami.client, p);
}

export interface StoredDmReply {
  enabled: boolean;
  text: string;
}

const DEFAULT_DM_REPLY =
  "👋 Les messages privés ne sont pas suivis. Pour contacter l'équipe Fucord, ouvre un ticket sur le serveur. Merci !";
const DM_COOLDOWN_MS = 3_600_000;
const dmCooldowns = new Map<string, number>();

export function loadDmReply(kami: Kami): StoredDmReply {
  const row = kami.db.select().from(kv).where(eq(kv.key, "dmReply")).get();
  return (row?.value as StoredDmReply | undefined) ?? { enabled: true, text: DEFAULT_DM_REPLY };
}

export function saveDmReply(kami: Kami, value: StoredDmReply): void {
  kami.db.insert(kv).values({ key: "dmReply", value }).onConflictDoUpdate({ target: kv.key, set: { value, updatedAt: Date.now() } }).run();
}

export async function onDirectMessage(kami: Kami, message: Message): Promise<void> {
  if (message.inGuild() || message.author.bot || message.author.id === kami.client.user?.id) return;
  if (kami.perms.isBlacklisted(message.author.id)) return;
  const cfg = loadDmReply(kami);
  if (!cfg.enabled || !cfg.text) return;
  const until = dmCooldowns.get(message.author.id) ?? 0;
  if (until > Date.now()) return;
  dmCooldowns.set(message.author.id, Date.now() + DM_COOLDOWN_MS);
  await message.author.send(cfg.text.slice(0, 2000)).catch(() => {});
}

export function inviteUrl(client: Client): string {
  return client.generateInvite({
    scopes: [OAuth2Scopes.Bot, OAuth2Scopes.ApplicationsCommands],
    permissions: [PermissionFlagsBits.Administrator],
  });
}

export function pingCommand(): Command {
  return {
    name: "ping",
    description: "Latence du bot et de l'API Discord",
    category: "utilitaire",
    level: PermLevel.Public,
    slash: { group: "util" },
    async run(ctx) {
      const start = Date.now();
      const msg = await ctx.reply({ components: [card({ accent: "info", icon: "activity", title: "Ping…" })] });
      const rtt = Date.now() - start;
      const view = toV2({
        components: [
          card({
            accent: "info",
            icon: "activity",
            title: "Pong",
            fields: [
              { name: "WebSocket", value: `\`${ctx.kami.client.ws.ping} ms\``, inline: true },
              { name: "Aller-retour", value: `\`${rtt} ms\``, inline: true },
              { name: "En ligne depuis", value: formatDuration(ctx.kami.client.uptime ?? 0), inline: true },
            ],
            footer: ctx.settings.general.footer,
          }),
        ],
      });
      if (ctx.interaction) return ctx.interaction.editReply(view);
      return msg?.edit(view);
    },
  };
}

export function prefixCommand(): Command {
  return {
    name: "prefix",
    description: "Change le préfixe du bot sur ce serveur",
    category: "bot",
    level: PermLevel.BotOwner,
    slash: { group: "config" },
    options: [{ name: "prefixe", description: "Nouveau préfixe (1 à 5 caractères)", type: "string", required: true }],
    async run(ctx) {
      const value = ctx.string("prefixe")!.trim();
      if (!value || value.length > 5 || /\s/.test(value)) return ctx.error("Préfixe invalide (1 à 5 caractères, sans espace).");
      ctx.kami.settings.patch(ctx.guild.id, "general", { prefix: value });
      return ctx.success(`Nouveau préfixe : \`${value}\``);
    },
  };
}

export function themeCommand(): Command {
  return {
    name: "theme",
    description: "Change la couleur des embeds du bot",
    category: "bot",
    level: PermLevel.BotOwner,
    slash: { group: "config" },
    options: [{ name: "couleur", description: "Couleur hexadécimale, ex : #8b5cf6", type: "string", required: true }],
    async run(ctx) {
      let value = ctx.string("couleur")!.trim();
      if (!value.startsWith("#")) value = `#${value}`;
      if (!/^#[0-9a-fA-F]{6}$/.test(value)) return ctx.error("Couleur invalide. Exemple : `#8b5cf6`.");
      ctx.kami.settings.patch(ctx.guild.id, "general", { color: value.toLowerCase() });
      return ctx.success(`Nouvelle couleur : \`${value}\``);
    },
  };
}

export function botconfigCommand(): Command {
  return {
    name: "botconfig",
    description: "Gère le profil et le statut du bot",
    category: "bot",
    level: PermLevel.BotOwner,
    subcommands: [
      {
        name: "name",
        description: "Change le nom du bot (limité par Discord à 2 fois par heure)",
        options: [{ name: "nom", description: "Nouveau nom", type: "string", required: true, rest: true }],
        async run(ctx) {
          await ctx.kami.client.user!.setUsername(ctx.string("nom")!);
          return ctx.success(`Nom changé en **${ctx.kami.client.user!.username}**.`);
        },
      },
      {
        name: "avatar",
        description: "Change l'avatar du bot",
        options: [{ name: "url", description: "URL de l'image (ou pièce jointe en préfixe)", type: "string" }],
        async run(ctx) {
          const url = ctx.string("url") ?? ctx.message?.attachments.first()?.url;
          if (!url) return ctx.error("Donne une URL ou joins une image.");
          await ctx.kami.client.user!.setAvatar(url);
          return ctx.success("Avatar mis à jour.");
        },
      },
      {
        name: "status",
        description: "Change le statut et l'activité du bot",
        options: [
          {
            name: "statut",
            description: "Statut",
            type: "string",
            required: true,
            choices: [
              { name: "En ligne", value: "online" },
              { name: "Inactif", value: "idle" },
              { name: "Ne pas déranger", value: "dnd" },
              { name: "Invisible", value: "invisible" },
            ],
          },
          {
            name: "type",
            description: "Type d'activité",
            type: "string",
            choices: [
              { name: "Joue à", value: "playing" },
              { name: "Regarde", value: "watching" },
              { name: "Écoute", value: "listening" },
              { name: "Participe à", value: "competing" },
              { name: "Statut personnalisé", value: "custom" },
              { name: "Aucune", value: "none" },
            ],
          },
          { name: "texte", description: "Texte de l'activité", type: "string", rest: true },
        ],
        async run(ctx) {
          const current = loadPresence(ctx.kami);
          const next: StoredPresence = {
            status: ctx.string("statut") as StoredPresence["status"],
            activityType: (ctx.string("type") as StoredPresence["activityType"] | null) ?? current.activityType,
            activityText: ctx.string("texte") ?? current.activityText,
          };
          savePresence(ctx.kami, next);
          return ctx.success("Statut mis à jour.");
        },
      },
      {
        name: "invite",
        description: "Lien d'invitation du bot",
        async run(ctx) {
          return ctx.info(`[Inviter Fucord](${inviteUrl(ctx.kami.client)})`, true);
        },
      },
      {
        name: "dmreply",
        description: "Réponse auto aux MP (sans argument : affiche l'actuelle ; « off » : désactive)",
        options: [{ name: "texte", description: "Nouveau texte, ou « off » pour désactiver", type: "string", rest: true }],
        async run(ctx) {
          const text = ctx.string("texte");
          const current = loadDmReply(ctx.kami);
          if (!text) {
            return ctx.info(current.enabled ? `Réponse MP actuelle :\n>>> ${current.text}` : "Réponse automatique aux MP **désactivée**.", true);
          }
          if (text.toLowerCase() === "off") {
            saveDmReply(ctx.kami, { enabled: false, text: current.text });
            return ctx.success("Réponse automatique aux MP désactivée.");
          }
          saveDmReply(ctx.kami, { enabled: true, text: text.slice(0, 2000) });
          return ctx.success("Réponse automatique aux MP mise à jour.");
        },
      },
    ],
  };
}

export function serverCommand(): Command {
  return {
    name: "server",
    aliases: ["servers"],
    description: "Gère les serveurs où se trouve le bot",
    category: "bot",
    level: PermLevel.BotOwner,
    defaultSubcommand: "list",
    subcommands: [
      {
        name: "list",
        description: "Liste les serveurs du bot",
        async run(ctx) {
          const lines = ctx.kami.client.guilds.cache.map((g) => `**${g.name}** — \`${g.id}\` — ${g.memberCount} membres`);
          return ctx.reply({ embeds: [ctx.embed().setTitle(`Serveurs (${lines.length})`).setDescription(chunkText(lines)[0] ?? "—")] });
        },
      },
      {
        name: "leave",
        description: "Fait quitter un serveur au bot",
        level: PermLevel.Creator,
        options: [{ name: "id", description: "ID du serveur", type: "string", required: true }],
        async run(ctx) {
          const guild = ctx.kami.client.guilds.cache.get(ctx.string("id")!);
          if (!guild) return ctx.error("Serveur introuvable.");
          const name = guild.name;
          await guild.leave();
          return ctx.success(`Serveur **${name}** quitté.`);
        },
      },
      {
        name: "invite",
        description: "Crée une invitation vers un serveur du bot",
        options: [{ name: "id", description: "ID du serveur", type: "string", required: true }],
        async run(ctx) {
          const guild = ctx.kami.client.guilds.cache.get(ctx.string("id")!);
          const channel = guild?.channels.cache.find((c) => c.isTextBased() && "createInvite" in c && !!guild.members.me?.permissionsIn(c).has("CreateInstantInvite"));
          if (!guild || !channel || !("createInvite" in channel)) return ctx.error("Impossible de créer une invitation pour ce serveur.");
          const invite = await channel.createInvite({ maxAge: 3600, maxUses: 1, unique: true, reason: `Demandée par ${ctx.user.tag}` });
          return ctx.info(`Invitation (1 utilisation, 1 h) : ${invite.url}`, true);
        },
      },
    ],
  };
}
