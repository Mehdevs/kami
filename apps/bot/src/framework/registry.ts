import {
  ApplicationCommandType,
  type ChatInputCommandInteraction,
  ContextMenuCommandBuilder,
  type RESTPostAPIApplicationCommandsJSONBody,
  SlashCommandBuilder,
  SlashCommandSubcommandBuilder,
  SlashCommandSubcommandGroupBuilder,
} from "discord.js";
import type { Command, CommandOption, ContextMenuDef, SubcommandDef } from "./types";

const NAME_RE = /^[a-z0-9_-]{1,32}$/;

export const SLASH_GROUP_DESCRIPTIONS: Record<string, string> = {
  mod: "Commandes de modération",
  util: "Commandes utilitaires",
  config: "Configuration du bot et du serveur",
  antiraid: "Protection anti-raid",
  bot: "Gestion du bot",
  community: "Communauté : niveaux, invitations, giveaways…",
};

function desc(text: string): string {
  const t = text.trim() || "—";
  return t.length > 100 ? `${t.slice(0, 99)}…` : t;
}

function applyOptions(target: SlashCommandSubcommandBuilder, options: CommandOption[] = []): void {
  const sorted = [...options].sort((a, b) => Number(!!b.required) - Number(!!a.required));
  for (const o of sorted) {
    if (!NAME_RE.test(o.name)) throw new Error(`Nom d'option slash invalide : ${o.name}`);
    const required = !!o.required;
    switch (o.type) {
      case "string":
      case "duration":
        target.addStringOption((b) => {
          b.setName(o.name).setDescription(desc(o.type === "duration" ? `${o.description} (ex : 10m, 2h, 7d)` : o.description)).setRequired(required);
          if (o.choices) b.addChoices(...o.choices.map((c) => ({ name: c.name, value: String(c.value) })));
          return b;
        });
        break;
      case "integer":
        target.addIntegerOption((b) => {
          b.setName(o.name).setDescription(desc(o.description)).setRequired(required);
          if (o.min !== undefined) b.setMinValue(o.min);
          if (o.max !== undefined) b.setMaxValue(o.max);
          if (o.choices) b.addChoices(...o.choices.map((c) => ({ name: c.name, value: Number(c.value) })));
          return b;
        });
        break;
      case "number":
        target.addNumberOption((b) => {
          b.setName(o.name).setDescription(desc(o.description)).setRequired(required);
          if (o.min !== undefined) b.setMinValue(o.min);
          if (o.max !== undefined) b.setMaxValue(o.max);
          return b;
        });
        break;
      case "boolean":
        target.addBooleanOption((b) => b.setName(o.name).setDescription(desc(o.description)).setRequired(required));
        break;
      case "user":
      case "member":
        target.addUserOption((b) => b.setName(o.name).setDescription(desc(o.description)).setRequired(required));
        break;
      case "role":
        target.addRoleOption((b) => b.setName(o.name).setDescription(desc(o.description)).setRequired(required));
        break;
      case "channel":
        target.addChannelOption((b) => {
          b.setName(o.name).setDescription(desc(o.description)).setRequired(required);
          if (o.channelTypes) b.addChannelTypes(...(o.channelTypes as never[]));
          return b;
        });
        break;
    }
  }
}

function subBuilder(name: string, description: string, options?: CommandOption[]): SlashCommandSubcommandBuilder {
  const b = new SlashCommandSubcommandBuilder().setName(name).setDescription(desc(description));
  applyOptions(b, options);
  return b;
}

export interface SlashTarget {
  command: Command;
  sub: SubcommandDef | null;
}

export class CommandRegistry {
  private commands = new Map<string, Command>();
  private aliases = new Map<string, string>();
  private slashMap = new Map<string, SlashTarget>();
  readonly contextMenus: ContextMenuDef[] = [];

  add(command: Command): void {
    const name = command.name.toLowerCase();
    if (this.commands.has(name) || this.aliases.has(name)) throw new Error(`Commande en double : ${name}`);
    this.commands.set(name, command);
    for (const alias of command.aliases ?? []) {
      const a = alias.toLowerCase();
      if (this.commands.has(a) || this.aliases.has(a)) throw new Error(`Alias en double : ${a} (${name})`);
      this.aliases.set(a, name);
    }
  }

  addContextMenu(def: ContextMenuDef): void {
    this.contextMenus.push(def);
  }

  get(nameOrAlias: string): Command | undefined {
    const key = nameOrAlias.toLowerCase();
    return this.commands.get(key) ?? this.commands.get(this.aliases.get(key) ?? "");
  }

  all(): Command[] {
    return [...this.commands.values()];
  }

  resolveSlash(interaction: ChatInputCommandInteraction): SlashTarget | null {
    const group = interaction.options.getSubcommandGroup(false);
    const sub = interaction.options.getSubcommand(false);
    const path = [interaction.commandName, group, sub].filter(Boolean).join("/");
    return this.slashMap.get(path) ?? null;
  }

  /** Construit les commandes slash : chaque `slash.group` devient `/group <commande>`. */
  buildSlash(): RESTPostAPIApplicationCommandsJSONBody[] {
    this.slashMap.clear();
    const out: RESTPostAPIApplicationCommandsJSONBody[] = [];
    const groups = new Map<string, Command[]>();
    const top: Command[] = [];

    for (const cmd of this.commands.values()) {
      if (cmd.slash === false) continue;
      const group = cmd.slash?.group;
      if (group) groups.set(group, [...(groups.get(group) ?? []), cmd]);
      else top.push(cmd);
    }

    for (const cmd of top) {
      if (!NAME_RE.test(cmd.name)) throw new Error(`Nom de commande slash invalide : ${cmd.name}`);
      if (groups.has(cmd.name)) throw new Error(`Conflit : la commande /${cmd.name} porte le nom d'un groupe`);
      const b = new SlashCommandBuilder().setName(cmd.name).setDescription(desc(cmd.description)).setContexts(0);
      if (cmd.subcommands?.length) {
        for (const sub of cmd.subcommands) {
          b.addSubcommand(subBuilder(sub.name, sub.description, sub.options));
          this.slashMap.set(`${cmd.name}/${sub.name}`, { command: cmd, sub });
        }
      } else {
        applyOptions(b as unknown as SlashCommandSubcommandBuilder, cmd.options);
        this.slashMap.set(cmd.name, { command: cmd, sub: null });
      }
      out.push(b.toJSON());
    }

    for (const [group, cmds] of groups) {
      if (!NAME_RE.test(group)) throw new Error(`Nom de groupe slash invalide : ${group}`);
      if (cmds.length > 25) throw new Error(`Le groupe /${group} dépasse 25 commandes (${cmds.length})`);
      const b = new SlashCommandBuilder().setName(group).setDescription(desc(SLASH_GROUP_DESCRIPTIONS[group] ?? group)).setContexts(0);
      for (const cmd of cmds) {
        if (cmd.subcommands?.length) {
          const g = new SlashCommandSubcommandGroupBuilder().setName(cmd.name).setDescription(desc(cmd.description));
          for (const sub of cmd.subcommands) {
            g.addSubcommand(subBuilder(sub.name, sub.description, sub.options));
            this.slashMap.set(`${group}/${cmd.name}/${sub.name}`, { command: cmd, sub });
          }
          b.addSubcommandGroup(g);
        } else {
          b.addSubcommand(subBuilder(cmd.name, cmd.description, cmd.options));
          this.slashMap.set(`${group}/${cmd.name}`, { command: cmd, sub: null });
        }
      }
      out.push(b.toJSON());
    }

    for (const menu of this.contextMenus) {
      out.push(
        new ContextMenuCommandBuilder()
          .setName(menu.name)
          .setType(menu.type === "message" ? ApplicationCommandType.Message : ApplicationCommandType.User)
          .setContexts(0)
          .toJSON() as RESTPostAPIApplicationCommandsJSONBody,
      );
    }

    if (out.length > 100) throw new Error(`Trop de commandes slash de premier niveau (${out.length} > 100)`);
    return out;
  }
}
