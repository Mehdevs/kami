import type { LogEntryInput } from "@kami/core";
import type { Db } from "@kami/core/db";
import { logs } from "@kami/core/db";
import { type AttachmentBuilder, type Client, EmbedBuilder, type Guild } from "discord.js";
import type { Logger } from "../logger";
import { toV2 } from "../ui/v2";
import type { Embeds } from "./embeds";
import type { EventBus } from "./events";
import type { SettingsService } from "./settings";

export interface GuildLogInput extends LogEntryInput {
  /** Embed envoyé dans le salon de logs. Par défaut : le résumé. */
  embed?: EmbedBuilder;
  files?: AttachmentBuilder[];
  /** N'enregistre qu'en base (pas d'envoi dans le salon). */
  silent?: boolean;
}

export class GuildLogger {
  constructor(
    private client: Client,
    private db: Db,
    private settings: SettingsService,
    private embeds: Embeds,
    private bus: EventBus,
    private pino: Logger,
  ) {}

  async log(input: GuildLogInput): Promise<number | null> {
    const row = this.db
      .insert(logs)
      .values({
        guildId: input.guildId,
        category: input.category,
        event: input.event,
        summary: input.summary,
        actorId: input.actorId ?? null,
        targetId: input.targetId ?? null,
        channelId: input.channelId ?? null,
        data: input.data ?? null,
      })
      .returning({ id: logs.id, createdAt: logs.createdAt })
      .get();

    this.bus.emit("live", {
      type: "log",
      log: {
        id: row.id,
        guildId: input.guildId,
        category: input.category,
        event: input.event,
        summary: input.summary,
        actorId: input.actorId ?? null,
        targetId: input.targetId ?? null,
        channelId: input.channelId ?? null,
        createdAt: row.createdAt,
      },
    });

    if (!input.silent) await this.send(input);
    return row.id;
  }

  private async send(input: GuildLogInput): Promise<void> {
    const conf = this.settings.section(input.guildId, "logs");
    if (!conf.enabled) return;
    const channelId = conf.channels[input.category];
    if (!channelId) return;
    const guild: Guild | undefined = this.client.guilds.cache.get(input.guildId);
    const channel = guild?.channels.cache.get(channelId);
    if (!channel?.isTextBased() || !("send" in channel)) return;
    const embed = input.embed ?? this.embeds.base(input.guildId).setDescription(input.summary);
    if (!embed.data.timestamp) embed.setTimestamp();
    try {
      await channel.send({ ...toV2({ embeds: [embed], files: input.files }), allowedMentions: { parse: [] } });
    } catch (err) {
      this.pino.warn({ err, guildId: input.guildId, channelId }, "Envoi du log impossible");
    }
  }
}
