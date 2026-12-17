import type { PermLevel } from "@kami/core";
import type { RolePerm } from "@kami/core/db";
import type { GuildSettings } from "@kami/core/settings";
import {
  type AttachmentBuilder,
  type ChatInputCommandInteraction,
  type ContainerBuilder,
  type EmbedBuilder,
  type Guild,
  type GuildBasedChannel,
  type GuildMember,
  type GuildTextBasedChannel,
  type Message,
  MessageFlags,
  type Role,
  type User,
} from "discord.js";
import { card, type CardOptions, note, type NoteKind, type Row, type TopLevel, toV2 } from "../ui/v2";
import type { ArgValues } from "./args";
import type { Kami } from "./kami";
import type { Command, SubcommandDef } from "./types";

export interface ReplyPayload {
  content?: string;
  embeds?: EmbedBuilder[];
  /** Lignes de boutons/menus et/ou conteneurs Components V2. */
  components?: (Row | ContainerBuilder | TopLevel)[];
  files?: AttachmentBuilder[];
  /** Slash uniquement : réponse visible seulement par l'auteur. */
  ephemeral?: boolean;
}

export class CommandContext {
  readonly source: "prefix" | "slash";

  constructor(
    readonly kami: Kami,
    readonly guild: Guild,
    readonly member: GuildMember,
    readonly channel: GuildTextBasedChannel,
    readonly command: Command,
    readonly subcommand: SubcommandDef | null,
    readonly level: PermLevel,
    readonly rolePerms: RolePerm[],
    readonly args: ArgValues,
    readonly prefix: string,
    readonly message: Message<true> | null,
    readonly interaction: ChatInputCommandInteraction<"cached"> | null,
  ) {
    this.source = interaction ? "slash" : "prefix";
  }

  get user(): User {
    return this.member.user;
  }

  get settings(): GuildSettings {
    return this.kami.settings.get(this.guild.id);
  }

  has(name: string): boolean {
    return this.args[name] !== undefined && this.args[name] !== null;
  }

  string(name: string): string | null {
    const v = this.args[name];
    return typeof v === "string" ? v : v === undefined || v === null ? null : String(v);
  }

  number(name: string): number | null {
    const v = this.args[name];
    return typeof v === "number" ? v : null;
  }

  boolean(name: string): boolean | null {
    const v = this.args[name];
    return typeof v === "boolean" ? v : null;
  }

  /** Durée en millisecondes. */
  duration(name: string): number | null {
    return this.number(name);
  }

  userArg(name: string): User | null {
    const v = this.args[name] as User | GuildMember | undefined;
    if (!v) return null;
    return "user" in v ? v.user : v;
  }

  memberArg(name: string): GuildMember | null {
    return (this.args[name] as GuildMember | undefined) ?? null;
  }

  role(name: string): Role | null {
    return (this.args[name] as Role | undefined) ?? null;
  }

  channelArg(name: string): GuildBasedChannel | null {
    return (this.args[name] as GuildBasedChannel | undefined) ?? null;
  }

  async defer(ephemeral = false): Promise<void> {
    if (this.interaction && !this.interaction.deferred && !this.interaction.replied) {
      await this.interaction.deferReply({ flags: ephemeral ? MessageFlags.Ephemeral : undefined });
    } else if (this.message) {
      await this.channel.sendTyping().catch(() => {});
    }
  }

  /** Toute réponse est envoyée en Components V2 : les embeds sont convertis en cartes Kami. */
  async reply(payload: string | ReplyPayload): Promise<Message | null> {
    const p: ReplyPayload = typeof payload === "string" ? { content: payload } : payload;
    const v2 = toV2(p);
    const base = { components: v2.components, files: v2.files, allowedMentions: { parse: [] as never[], repliedUser: false } };
    const flags = (p.ephemeral ? MessageFlags.Ephemeral : 0) | MessageFlags.IsComponentsV2;
    if (this.interaction) {
      const i = this.interaction;
      if (i.deferred && !i.replied) return i.editReply({ ...base, flags: MessageFlags.IsComponentsV2 });
      if (i.replied) return i.followUp({ ...base, flags });
      const res = await i.reply({ ...base, flags, withResponse: true });
      return res.resource?.message ?? null;
    }
    try {
      return await this.message!.reply({ ...base, flags: MessageFlags.IsComponentsV2 });
    } catch {
      return this.channel.send({ ...base, flags: MessageFlags.IsComponentsV2 });
    }
  }

  /** Répond avec une ou plusieurs cartes Kami. */
  cards(cards: CardOptions | CardOptions[], extra: Omit<ReplyPayload, "embeds" | "content"> = {}): Promise<Message | null> {
    const list = (Array.isArray(cards) ? cards : [cards]).map((o) => card({ footer: this.settings.general.footer, ...o }));
    return this.reply({ ...extra, components: [...list, ...(extra.components ?? [])] });
  }

  private note(kind: NoteKind, text: string, ephemeral: boolean): Promise<Message | null> {
    return this.reply({ components: [note(kind, text)], ephemeral });
  }

  success(text: string, ephemeral = false): Promise<Message | null> {
    return this.note("success", text, ephemeral);
  }

  error(text: string): Promise<Message | null> {
    return this.note("error", text, true);
  }

  warn(text: string, ephemeral = false): Promise<Message | null> {
    return this.note("warn", text, ephemeral);
  }

  info(text: string, ephemeral = false): Promise<Message | null> {
    return this.note("info", text, ephemeral);
  }

  embed(): EmbedBuilder {
    return this.kami.embeds.base(this.guild.id);
  }
}
