import { parseDuration } from "@kami/core";
import type { Guild } from "discord.js";
import type { CommandOption } from "./types";
import { resolveChannel, resolveMember, resolveRole, resolveUser, splitArgs } from "./util";

export type ArgValues = Record<string, unknown>;

export interface ParseResult {
  values: ArgValues;
  error?: string;
}

const TRUE = new Set(["on", "oui", "yes", "true", "1", "y", "o", "enable", "activer"]);
const FALSE = new Set(["off", "non", "no", "false", "0", "n", "disable", "desactiver", "désactiver"]);

async function parseOne(option: CommandOption, raw: string, guild: Guild): Promise<unknown> {
  switch (option.type) {
    case "string": {
      if (option.choices) {
        const choice = option.choices.find((c) => String(c.value).toLowerCase() === raw.toLowerCase() || c.name.toLowerCase() === raw.toLowerCase());
        return choice ? choice.value : undefined;
      }
      return raw;
    }
    case "integer":
    case "number": {
      const n = option.type === "integer" ? Number.parseInt(raw, 10) : Number.parseFloat(raw.replace(",", "."));
      if (!Number.isFinite(n) || (option.type === "integer" && !/^-?\d+$/.test(raw))) return undefined;
      if (option.min !== undefined && n < option.min) return undefined;
      if (option.max !== undefined && n > option.max) return undefined;
      if (option.choices && !option.choices.some((c) => c.value === n)) return undefined;
      return n;
    }
    case "boolean": {
      const v = raw.toLowerCase();
      if (TRUE.has(v)) return true;
      if (FALSE.has(v)) return false;
      return undefined;
    }
    case "duration":
      return parseDuration(raw) ?? undefined;
    case "user":
      return (await resolveUser(guild, raw)) ?? undefined;
    case "member":
      return (await resolveMember(guild, raw)) ?? undefined;
    case "role":
      return resolveRole(guild, raw) ?? undefined;
    case "channel": {
      const ch = resolveChannel(guild, raw);
      if (!ch) return undefined;
      if (option.channelTypes && !option.channelTypes.includes(ch.type)) return undefined;
      return ch;
    }
  }
}

function describe(option: CommandOption): string {
  switch (option.type) {
    case "member":
      return "un membre du serveur";
    case "user":
      return "un utilisateur";
    case "role":
      return "un rôle";
    case "channel":
      return "un salon";
    case "duration":
      return "une durée (ex : 10m, 2h, 7d)";
    case "integer":
      return `un nombre entier${option.min !== undefined ? ` ≥ ${option.min}` : ""}${option.max !== undefined ? ` ≤ ${option.max}` : ""}`;
    case "number":
      return "un nombre";
    case "boolean":
      return "on/off";
    case "string":
      return option.choices ? option.choices.map((c) => `\`${c.value}\``).join(", ") : "un texte";
  }
}

/**
 * Parse les arguments d'une commande préfixe selon ses options.
 * Les options optionnelles qui ne correspondent pas au jeton courant sont ignorées sans le consommer.
 */
export async function parseArgs(options: CommandOption[], input: string, guild: Guild): Promise<ParseResult> {
  const tokens = splitArgs(input);
  const values: ArgValues = {};
  let index = 0;
  for (const option of options) {
    const token = tokens[index];
    if (option.type === "string" && option.rest) {
      const rest = token ? input.slice(token.start).trim() : "";
      if (!rest) {
        if (option.required) return { values, error: `Argument manquant : \`${option.name}\` (${describe(option)}).` };
        continue;
      }
      values[option.name] = rest.replace(/^"([\s\S]*)"$/, "$1");
      index = tokens.length;
      break;
    }
    if (!token) {
      if (option.required) return { values, error: `Argument manquant : \`${option.name}\` (${describe(option)}).` };
      continue;
    }
    const parsed = await parseOne(option, token.value, guild);
    if (parsed === undefined) {
      if (option.required) return { values, error: `\`${token.value}\` n'est pas valide pour \`${option.name}\` : attendu ${describe(option)}.` };
      continue;
    }
    values[option.name] = parsed;
    index++;
  }
  return { values };
}

export function usageOf(prefix: string, path: string, options: CommandOption[] = []): string {
  const parts = options.map((o) => (o.required ? `<${o.name}>` : `[${o.name}]`));
  return `${prefix}${path}${parts.length ? ` ${parts.join(" ")}` : ""}`;
}
