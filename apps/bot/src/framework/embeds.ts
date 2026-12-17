import { EmbedBuilder } from "discord.js";
import { icon } from "../ui/icons";
import { ACCENT } from "../ui/theme";
import type { SettingsService } from "./settings";

export const COLORS = {
  success: ACCENT.success,
  error: ACCENT.error,
  warn: ACCENT.warn,
  info: ACCENT.info,
  raid: ACCENT.raid,
} as const;

/**
 * Embeds « classiques » : chaque envoi passe par `toV2()` qui les convertit en cartes Components V2.
 * La couleur de l'embed devient le liseré de la carte.
 */
export class Embeds {
  constructor(private settings: SettingsService) {}

  base(guildId: string | null): EmbedBuilder {
    const general = guildId ? this.settings.section(guildId, "general") : null;
    const color = general && general.color !== "#8b5cf6" ? parseInt(general.color.slice(1), 16) : ACCENT.kami;
    const embed = new EmbedBuilder().setColor(color);
    if (general?.footer) embed.setFooter({ text: general.footer });
    return embed;
  }

  success(guildId: string | null, text: string): EmbedBuilder {
    return this.base(guildId).setColor(COLORS.success).setDescription(`${icon("ok")} ${text}`);
  }

  error(guildId: string | null, text: string): EmbedBuilder {
    return this.base(guildId).setColor(COLORS.error).setDescription(`${icon("no")} ${text}`);
  }

  warn(guildId: string | null, text: string): EmbedBuilder {
    return this.base(guildId).setColor(COLORS.warn).setDescription(`${icon("warn")} ${text}`);
  }

  info(guildId: string | null, text: string): EmbedBuilder {
    return this.base(guildId).setColor(COLORS.info).setDescription(text);
  }
}
