import { PermLevel, randomToken } from "@kami/core";
import { apiEmbed } from "@kami/core/api";
import {
  ActionRowBuilder,
  type APIEmbed,
  ButtonBuilder,
  type ButtonInteraction,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  type ChannelSelectMenuInteraction,
  ChannelType,
  type MessageActionRowComponentBuilder,
  MessageFlags,
  ModalBuilder,
  type ModalSubmitInteraction,
  PermissionFlagsBits,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";
import { cid } from "../../framework/components";
import type { Kami } from "../../framework/kami";
import type { Command, ComponentInteraction } from "../../framework/types";
import { ts } from "../../framework/util";
import { iconEmoji, type IconName } from "../../ui/icons";
import { card, embedToCard, note, toV2 } from "../../ui/v2";

const TTL_MS = 15 * 60_000;

interface Session {
  id: string;
  userId: string;
  guildId: string;
  targetChannelId: string | null;
  data: APIEmbed;
  expiresAt: number;
}

const sessions = new Map<string, Session>();

export function embedLength(e: APIEmbed): number {
  return (
    (e.title?.length ?? 0) +
    (e.description?.length ?? 0) +
    (e.footer?.text.length ?? 0) +
    (e.author?.name.length ?? 0) +
    (e.fields ?? []).reduce((n, f) => n + f.name.length + f.value.length, 0)
  );
}

export function isEmptyEmbed(e: APIEmbed): boolean {
  return !e.title && !e.description && !e.fields?.length && !e.image && !e.thumbnail && !e.author && !e.footer;
}

export function parseHexColor(raw: string): number | null {
  const m = raw.trim().replace(/^#/, "").match(/^[0-9a-f]{6}$/i);
  return m ? parseInt(m[0], 16) : null;
}

/** Valide un embed candidat ; renvoie un message d'erreur en français ou null. */
export function validateEmbed(e: APIEmbed): string | null {
  const r = apiEmbed.safeParse(e);
  if (!r.success) {
    const issue = r.error.issues[0];
    return `Embed invalide (${issue?.path.join(".") || "racine"}) : ${issue?.message ?? "erreur"}`;
  }
  if (embedLength(e) > 6000) return "L'embed dépasse 6000 caractères au total.";
  return null;
}

function clean(e: APIEmbed): APIEmbed {
  const out: APIEmbed = {};
  for (const [k, v] of Object.entries(e) as [keyof APIEmbed, unknown][]) {
    if (v === undefined || v === null || v === "") continue;
    if (Array.isArray(v) && v.length === 0) continue;
    (out as Record<string, unknown>)[k] = v;
  }
  return out;
}

/** Le message final est exactement la carte de l'aperçu. */
export function finalCard(data: APIEmbed) {
  return embedToCard(data);
}

function render(kami: Kami, s: Session) {
  const preview = isEmptyEmbed(s.data)
    ? card({ accent: "neutral", body: [`-# APERÇU\n*Carte vide : utilise les boutons ci-dessous pour la composer.*`] })
    : finalCard(s.data);
  const b = (action: string, label: string, emoji: IconName, style = ButtonStyle.Secondary) =>
    new ButtonBuilder().setCustomId(cid("emb", s.id, action)).setLabel(label).setEmoji(iconEmoji(emoji)).setStyle(style);
  const row1 = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    b("title", "Titre", "edit"),
    b("desc", "Texte", "file"),
    b("color", "Couleur", "sparkles"),
    b("image", "Image", "image"),
    b("thumb", "Miniature", "image"),
  );
  const row2 = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    b("footer", "Pied", "scroll"),
    b("author", "Sur-titre", "user"),
    b("addf", "Champ", "plus"),
    b("delf", "Champ", "trash").setDisabled(!s.data.fields?.length),
    b("json", "JSON", "database"),
  );
  const select = new ChannelSelectMenuBuilder()
    .setCustomId(cid("emb", s.id, "chan"))
    .setPlaceholder("Salon de destination")
    .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement);
  if (s.targetChannelId) select.setDefaultChannels(s.targetChannelId);
  const row3 = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(select);
  const row4 = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    b("send", "Publier", "rocket", ButtonStyle.Success).setDisabled(!s.targetChannelId || isEmptyEmbed(s.data)),
    b("reset", "Réinitialiser", "refresh"),
    b("cancel", "Fermer", "no", ButtonStyle.Danger),
  );
  const head = card({
    accent: "info",
    icon: "edit",
    eyebrow: "Constructeur de carte",
    title: "Atelier",
    description: `Destination : ${s.targetChannelId ? `<#${s.targetChannelId}>` : "*non choisie*"} · expire ${ts(s.expiresAt, "R")}\n-# L'aperçu ci-dessous est exactement ce qui sera publié.`,
  });
  return toV2({ components: [head, preview, row1, row2, row3, row4] });
}

function input(id: string, label: string, style: TextInputStyle, value: string | undefined, max: number, required = false, placeholder?: string): ActionRowBuilder<TextInputBuilder> {
  const t = new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setRequired(required).setMaxLength(max);
  if (value) t.setValue(value.slice(0, max));
  if (placeholder) t.setPlaceholder(placeholder);
  return new ActionRowBuilder<TextInputBuilder>().addComponents(t);
}

function modalFor(s: Session, action: string): ModalBuilder | null {
  const d = s.data;
  const m = new ModalBuilder().setCustomId(cid("emb", s.id, "m", action));
  switch (action) {
    case "title":
      return m.setTitle("Titre").addComponents(input("title", "Titre", TextInputStyle.Short, d.title, 256), input("url", "Lien du titre (URL)", TextInputStyle.Short, d.url, 500));
    case "desc":
      return m.setTitle("Description").addComponents(input("description", "Description", TextInputStyle.Paragraph, d.description, 4000));
    case "color":
      return m.setTitle("Couleur du liseré").addComponents(input("color", "Couleur hexadécimale", TextInputStyle.Short, d.color !== undefined ? `#${d.color.toString(16).padStart(6, "0")}` : undefined, 7, false, "#d2452d"));
    case "image":
      return m.setTitle("Image").addComponents(input("url", "URL de l'image", TextInputStyle.Short, d.image?.url, 500));
    case "thumb":
      return m.setTitle("Miniature").addComponents(input("url", "URL de la miniature", TextInputStyle.Short, d.thumbnail?.url, 500));
    case "footer":
      return m.setTitle("Pied de page").addComponents(input("text", "Texte", TextInputStyle.Paragraph, d.footer?.text, 2048), input("icon", "URL de l'icône", TextInputStyle.Short, d.footer?.icon_url, 500));
    case "author":
      return m
        .setTitle("Auteur")
        .addComponents(input("name", "Nom", TextInputStyle.Short, d.author?.name, 256), input("icon", "URL de l'icône", TextInputStyle.Short, d.author?.icon_url, 500), input("url", "Lien (URL)", TextInputStyle.Short, d.author?.url, 500));
    case "addf":
      return m
        .setTitle("Ajouter un champ")
        .addComponents(
          input("name", "Nom du champ", TextInputStyle.Short, undefined, 256, true),
          input("value", "Valeur", TextInputStyle.Paragraph, undefined, 1024, true),
          input("inline", "En ligne ? (oui / non)", TextInputStyle.Short, "non", 3),
        );
    case "delf":
      return m.setTitle("Supprimer un champ").addComponents(input("index", `Numéro du champ (1 à ${d.fields?.length ?? 0})`, TextInputStyle.Short, String(d.fields?.length ?? 1), 2, true));
    case "json": {
      const json = JSON.stringify(d, null, 1);
      return m.setTitle("Import / export JSON").addComponents(input("json", "JSON de l'embed", TextInputStyle.Paragraph, json.length <= 4000 ? json : undefined, 4000, true));
    }
    default:
      return null;
  }
}

function applyModal(s: Session, action: string, i: ModalSubmitInteraction): APIEmbed | string {
  const v = (id: string) => i.fields.getTextInputValue(id).trim();
  const d: APIEmbed = { ...s.data };
  const url = (raw: string) => (raw ? raw : undefined);
  switch (action) {
    case "title":
      d.title = v("title") || undefined;
      d.url = url(v("url"));
      break;
    case "desc":
      d.description = v("description") || undefined;
      break;
    case "color": {
      const raw = v("color");
      if (!raw) d.color = undefined;
      else {
        const c = parseHexColor(raw);
        if (c === null) return "Couleur invalide. Exemple : `#d2452d`.";
        d.color = c;
      }
      break;
    }
    case "image":
      d.image = v("url") ? { url: v("url") } : undefined;
      break;
    case "thumb":
      d.thumbnail = v("url") ? { url: v("url") } : undefined;
      break;
    case "footer":
      d.footer = v("text") ? { text: v("text"), icon_url: url(v("icon")) } : undefined;
      break;
    case "author":
      d.author = v("name") ? { name: v("name"), icon_url: url(v("icon")), url: url(v("url")) } : undefined;
      break;
    case "addf": {
      if ((d.fields?.length ?? 0) >= 25) return "Un embed ne peut pas avoir plus de 25 champs.";
      const inline = /^(o|oui|y|yes|true|1)$/i.test(v("inline"));
      d.fields = [...(d.fields ?? []), { name: v("name"), value: v("value"), inline }];
      break;
    }
    case "delf": {
      const n = Number.parseInt(v("index"), 10);
      if (!d.fields?.length || !Number.isInteger(n) || n < 1 || n > d.fields.length) return "Numéro de champ invalide.";
      d.fields = d.fields.filter((_, idx) => idx !== n - 1);
      break;
    }
    case "json": {
      try {
        const parsed = JSON.parse(v("json")) as unknown;
        const obj = (parsed && typeof parsed === "object" && "embeds" in parsed ? (parsed as { embeds: unknown[] }).embeds[0] : parsed) as APIEmbed;
        return clean(obj ?? {});
      } catch {
        return "JSON invalide.";
      }
    }
    default:
      return "Action inconnue.";
  }
  return clean(d);
}

async function deny(i: ComponentInteraction, _kami: Kami, text: string): Promise<void> {
  await i.reply({ components: [note("error", text)], flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2 });
}

function closed(kind: "info" | "success", text: string) {
  return toV2({ components: [note(kind, text)] });
}

export async function onEmbedComponent(i: ComponentInteraction, args: string[], kami: Kami): Promise<void> {
  const [sessionId, action, sub] = args;
  const s = sessions.get(sessionId ?? "");
  if (!s || s.expiresAt < Date.now()) {
    sessions.delete(sessionId ?? "");
    if (i.isMessageComponent()) {
      await i.update(closed("info", "Session du constructeur expirée. Relance `embed`.")).catch(() => {});
      return;
    }
    return deny(i, kami, "Session de l'embed builder expirée.");
  }
  if (i.user.id !== s.userId) return deny(i, kami, "Seul l'auteur de ce builder peut l'utiliser.");

  if (i.isModalSubmit() && action === "m") {
    const result = applyModal(s, sub ?? "", i);
    if (typeof result === "string") return deny(i, kami, result);
    const error = validateEmbed(result);
    if (error) return deny(i, kami, error);
    s.data = result;
    if (i.isFromMessage()) await i.update(render(kami, s));
    else await i.reply({ ...render(kami, s), flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2 });
    return;
  }

  if (i.isChannelSelectMenu() && action === "chan") {
    s.targetChannelId = (i as ChannelSelectMenuInteraction).values[0] ?? null;
    await i.update(render(kami, s));
    return;
  }

  if (!i.isButton()) return;
  const button = i as ButtonInteraction;
  switch (action) {
    case "cancel":
      sessions.delete(s.id);
      await button.update(closed("info", "Constructeur fermé."));
      return;
    case "reset":
      s.data = {};
      await button.update(render(kami, s));
      return;
    case "send": {
      const guild = button.guild!;
      const channel = s.targetChannelId ? guild.channels.cache.get(s.targetChannelId) : null;
      if (!channel?.isTextBased() || !("send" in channel)) return deny(i, kami, "Salon de destination introuvable.");
      const member = await guild.members.fetch(i.user.id).catch(() => null);
      const needed = PermissionFlagsBits.SendMessages | PermissionFlagsBits.EmbedLinks;
      if (!member?.permissionsIn(channel).has(needed)) return deny(i, kami, "Tu ne peux pas envoyer d'embed dans ce salon.");
      if (!guild.members.me?.permissionsIn(channel).has(needed | PermissionFlagsBits.ViewChannel)) return deny(i, kami, "Je n'ai pas la permission d'envoyer un embed dans ce salon.");
      const error = validateEmbed(s.data);
      if (error || isEmptyEmbed(s.data)) return deny(i, kami, error ?? "L'embed est vide.");
      const msg = await channel.send(toV2({ components: [finalCard(s.data)] }));
      sessions.delete(s.id);
      await button.update(closed("success", `Carte publiée dans ${channel} · [voir le message](${msg.url})`));
      return;
    }
    default: {
      const modal = modalFor(s, action ?? "");
      if (!modal) return deny(i, kami, "Action inconnue.");
      await button.showModal(modal);
    }
  }
}

export function embedCommand(): Command {
  return {
    name: "embed",
    description: "Ouvre l'atelier de cartes interactif (aperçu en direct, publication dans un salon)",
    category: "gestion",
    level: PermLevel.Admin,
    slash: { group: "util" },
    async run(ctx) {
      const s: Session = {
        id: randomToken(6),
        userId: ctx.user.id,
        guildId: ctx.guild.id,
        targetChannelId: ctx.channel.type === ChannelType.GuildText || ctx.channel.type === ChannelType.GuildAnnouncement ? ctx.channel.id : null,
        data: {},
        expiresAt: Date.now() + TTL_MS,
      };
      sessions.set(s.id, s);
      return ctx.reply({ components: render(ctx.kami, s).components });
    },
  };
}

export function setupEmbedBuilder(kami: Kami): void {
  kami.components.register("emb", (i, args) => onEmbedComponent(i, args, kami));
  kami.scheduler.every("util-embed-gc", 60_000, () => {
    const now = Date.now();
    for (const [id, s] of sessions) if (s.expiresAt < now) sessions.delete(id);
  });
}
