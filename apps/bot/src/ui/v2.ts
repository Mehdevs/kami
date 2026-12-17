import {
  type ActionRowBuilder,
  type APIEmbed,
  type AttachmentBuilder,
  ContainerBuilder,
  type EmbedBuilder,
  FileBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
  type MessageActionRowComponentBuilder,
  SectionBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
  ThumbnailBuilder,
} from "discord.js";
import { icon, type IconName } from "./icons";
import { ACCENT, type AccentKey } from "./theme";

export type Row = ActionRowBuilder<MessageActionRowComponentBuilder>;
export type TopLevel = ContainerBuilder | Row | TextDisplayBuilder | MediaGalleryBuilder | SeparatorBuilder | FileBuilder | SectionBuilder;

export interface CardField {
  name: string;
  value: string;
  inline?: boolean;
}

export interface CardOptions {
  accent?: AccentKey | number;
  icon?: IconName;
  /** Petite ligne au-dessus du titre (catégorie, contexte). */
  eyebrow?: string;
  title?: string;
  url?: string;
  description?: string;
  /** URL ou `attachment://fichier` affichée à droite de l'en-tête. */
  thumbnail?: string;
  /** Image pleine largeur en haut de la carte. */
  banner?: string;
  fields?: CardField[];
  /** Image(s) pleine largeur en bas de la carte. */
  images?: string[];
  footer?: string;
  timestamp?: boolean | number;
  rows?: Row[];
  /** Ajoute un bloc de texte libre après les champs. */
  body?: string[];
}

const MAX_TEXT = 3900;

function clip(text: string, max = MAX_TEXT): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

function accentOf(accent: CardOptions["accent"]): number {
  if (typeof accent === "number") return accent;
  return ACCENT[accent ?? "kami"];
}

function header(o: CardOptions): string | null {
  const lines: string[] = [];
  if (o.eyebrow) lines.push(`-# ${o.eyebrow.toUpperCase()}`);
  if (o.title) {
    const t = o.url ? `[${o.title}](${o.url})` : o.title;
    lines.push(`## ${o.icon ? `${icon(o.icon)} ` : ""}${t}`);
  }
  if (o.description) lines.push(o.description);
  return lines.length ? clip(lines.join("\n")) : null;
}

function fieldsText(fields: CardField[]): string[] {
  const blocks: string[] = [];
  let inline: string[] = [];
  const flush = () => {
    if (inline.length) blocks.push(inline.join("\n"));
    inline = [];
  };
  for (const f of fields) {
    const value = f.value?.trim() || "—";
    const piece = `-# ${f.name.toUpperCase()}\n${value}`;
    if (f.inline) inline.push(`**${f.name}** · ${value.replace(/\n/g, " ")}`);
    else {
      flush();
      blocks.push(piece);
    }
  }
  flush();
  return blocks.map((b) => clip(b, 1800));
}

/** Carte Components V2 : conteneur à liseré coloré, en-tête, champs, images, pied de page. */
export function card(o: CardOptions): ContainerBuilder {
  const c = new ContainerBuilder().setAccentColor(accentOf(o.accent));
  if (o.banner) c.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(o.banner)));
  const head = header(o);
  if (head && o.thumbnail) {
    c.addSectionComponents(
      new SectionBuilder().addTextDisplayComponents(new TextDisplayBuilder().setContent(head)).setThumbnailAccessory(new ThumbnailBuilder().setURL(o.thumbnail)),
    );
  } else if (head) c.addTextDisplayComponents(new TextDisplayBuilder().setContent(head));

  const blocks = [...(o.fields?.length ? fieldsText(o.fields) : []), ...(o.body ?? []).map((b) => clip(b, 1800))];
  if (blocks.length) {
    if (head) c.addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small));
    for (const b of blocks) c.addTextDisplayComponents(new TextDisplayBuilder().setContent(b));
  }
  if (o.images?.length) {
    c.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(...o.images.slice(0, 10).map((u) => new MediaGalleryItemBuilder().setURL(u))));
  }
  for (const r of o.rows ?? []) c.addActionRowComponents(r);
  const foot = [o.footer, o.timestamp ? `<t:${Math.floor((typeof o.timestamp === "number" ? o.timestamp : Date.now()) / 1000)}:R>` : null].filter(Boolean).join(" · ");
  if (foot) {
    c.addSeparatorComponents(new SeparatorBuilder().setDivider(false).setSpacing(SeparatorSpacingSize.Small));
    c.addTextDisplayComponents(new TextDisplayBuilder().setContent(`-# ${foot}`));
  }
  return c;
}

export type NoteKind = "success" | "error" | "warn" | "info";
const NOTE_ICON: Record<NoteKind, IconName> = { success: "ok", error: "no", warn: "warn", info: "info" };

/** Message court : une ligne d'icône + texte dans un conteneur coloré. */
export function note(kind: NoteKind, text: string, footer?: string): ContainerBuilder {
  const c = new ContainerBuilder().setAccentColor(ACCENT[kind]);
  c.addTextDisplayComponents(new TextDisplayBuilder().setContent(clip(`${icon(NOTE_ICON[kind])} ${text}`)));
  if (footer) c.addTextDisplayComponents(new TextDisplayBuilder().setContent(`-# ${footer}`));
  return c;
}

function embedJson(e: EmbedBuilder | APIEmbed): APIEmbed {
  return "toJSON" in e ? (e as EmbedBuilder).toJSON() : (e as APIEmbed);
}

/** Convertit un embed classique en carte V2 dans le style Kami. */
export function embedToCard(e: EmbedBuilder | APIEmbed, rows?: Row[]): ContainerBuilder {
  const d = embedJson(e);
  const eyebrow = d.author?.name;
  return card({
    accent: d.color ?? "kami",
    eyebrow,
    title: d.title,
    url: d.url,
    description: d.description,
    thumbnail: d.thumbnail?.url,
    fields: d.fields?.map((f) => ({ name: f.name, value: f.value, inline: f.inline })),
    images: d.image?.url ? [d.image.url] : undefined,
    footer: d.footer?.text,
    timestamp: d.timestamp ? Date.parse(d.timestamp) : undefined,
    rows,
  });
}

export interface ClassicPayload {
  content?: string | null;
  embeds?: (EmbedBuilder | APIEmbed)[];
  components?: (Row | ContainerBuilder | TopLevel)[];
  files?: AttachmentBuilder[];
}

export interface V2Payload {
  components: TopLevel[];
  files?: AttachmentBuilder[];
  flags: MessageFlags.IsComponentsV2;
  allowedMentions?: { parse?: ("users" | "roles" | "everyone")[]; users?: string[]; roles?: string[]; repliedUser?: boolean };
}

function referenced(containers: TopLevel[]): string {
  return JSON.stringify(containers.map((c) => ("toJSON" in c ? c.toJSON() : c)));
}

/**
 * Convertit un payload classique (content/embeds/components/files) en message Components V2.
 * Les pièces jointes non référencées sont affichées en galerie (images) ou en fichier.
 */
export function toV2(p: ClassicPayload): V2Payload {
  const out: TopLevel[] = [];
  const containers = (p.components ?? []).filter((c): c is ContainerBuilder => c instanceof ContainerBuilder);
  const others = (p.components ?? []).filter((c) => !(c instanceof ContainerBuilder));
  if (p.content) out.push(new TextDisplayBuilder().setContent(clip(p.content)));
  for (const e of p.embeds ?? []) out.push(embedToCard(e));
  out.push(...containers);
  const used = referenced(out);
  const images: string[] = [];
  for (const f of p.files ?? []) {
    const name = f.name ?? "";
    if (!name || used.includes(`attachment://${name}`)) continue;
    if (/\.(png|jpe?g|gif|webp)$/i.test(name)) images.push(`attachment://${name}`);
    else out.push(new FileBuilder().setURL(`attachment://${name}`));
  }
  if (images.length) out.push(new MediaGalleryBuilder().addItems(...images.slice(0, 10).map((u) => new MediaGalleryItemBuilder().setURL(u))));
  out.push(...(others as TopLevel[]));
  return { components: out, files: p.files, flags: MessageFlags.IsComponentsV2 };
}

/** Raccourci : une ou plusieurs cartes + boutons hors carte. */
export function v2(...parts: (ContainerBuilder | Row | TopLevel)[]): V2Payload {
  return { components: parts, flags: MessageFlags.IsComponentsV2 };
}

export function separator(divider = true, large = false): SeparatorBuilder {
  return new SeparatorBuilder().setDivider(divider).setSpacing(large ? SeparatorSpacingSize.Large : SeparatorSpacingSize.Small);
}

export function text(content: string): TextDisplayBuilder {
  return new TextDisplayBuilder().setContent(clip(content));
}

/** Barre de progression textuelle (sondages, XP…). */
export function bar(ratio: number, width = 14): string {
  const r = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
  const full = Math.round(r * width);
  return `${"█".repeat(full)}${"░".repeat(width - full)}`;
}
