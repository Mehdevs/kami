import type { PermLevel } from "@kami/core";
import type {
  ButtonInteraction,
  ChannelType,
  MessageContextMenuCommandInteraction,
  ModalSubmitInteraction,
  AnySelectMenuInteraction,
  UserContextMenuCommandInteraction,
} from "discord.js";
import type { CommandContext } from "./context";
import type { Kami } from "./kami";

export type OptionType = "string" | "integer" | "number" | "boolean" | "user" | "member" | "role" | "channel" | "duration";

export interface CommandOption {
  name: string;
  description: string;
  type: OptionType;
  required?: boolean;
  /** Pour `string` : consomme tout le reste du message (préfixe). */
  rest?: boolean;
  choices?: { name: string; value: string | number }[];
  min?: number;
  max?: number;
  channelTypes?: ChannelType[];
}

export type CommandCategory =
  | "utilitaire"
  | "moderation"
  | "gestion"
  | "antiraid"
  | "logs"
  | "communaute"
  | "bot";

export const CATEGORY_LABELS: Record<CommandCategory, string> = {
  utilitaire: "🧰 Utilitaire",
  moderation: "🛡️ Modération",
  gestion: "⚙️ Gestion du serveur",
  antiraid: "🚨 Anti-raid",
  logs: "📜 Logs",
  communaute: "🎉 Communauté",
  bot: "🤖 Bot",
};

export type RunFn = (ctx: CommandContext) => Promise<unknown> | unknown;

export interface SubcommandDef {
  name: string;
  aliases?: string[];
  description: string;
  options?: CommandOption[];
  /** Surcharge le niveau de la commande parente. */
  level?: PermLevel;
  run: RunFn;
}

export interface Command {
  name: string;
  aliases?: string[];
  description: string;
  category: CommandCategory;
  level: PermLevel;
  /** Donne accès à la commande aux rôles ayant cette permission spéciale, quel que soit leur niveau. */
  flag?: "giveaway";
  usage?: string;
  examples?: string[];
  options?: CommandOption[];
  subcommands?: SubcommandDef[];
  /** Sous-commande utilisée quand aucune n'est précisée en préfixe (ex : `+wl` = `+wl list`). */
  defaultSubcommand?: string;
  /** `false` = commande préfixe uniquement. `group` = regroupée sous `/group`. */
  slash?: false | { group?: string };
  cooldownMs?: number;
  run?: RunFn;
}

export interface ContextMenuDef {
  name: string;
  type: "message" | "user";
  level: PermLevel;
  run: (interaction: MessageContextMenuCommandInteraction | UserContextMenuCommandInteraction, kami: Kami) => Promise<unknown>;
}

export type ComponentInteraction = ButtonInteraction | AnySelectMenuInteraction | ModalSubmitInteraction;

/**
 * Handler de composant. Le customId a la forme `prefix:arg1:arg2…` (100 caractères max).
 * `args` contient les segments après le préfixe.
 */
export type ComponentHandler = (interaction: ComponentInteraction, args: string[], kami: Kami) => Promise<unknown>;

export interface KamiModule {
  name: string;
  commands?: Command[];
  contextMenus?: ContextMenuDef[];
  setup?: (kami: Kami) => void | Promise<void>;
}
