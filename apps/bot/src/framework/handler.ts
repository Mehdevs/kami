import { hasGiveawayPerm, parseDuration, PERM_LABELS, PermLevel } from "@kami/core";
import {
  type ChatInputCommandInteraction,
  type GuildMember,
  type GuildTextBasedChannel,
  type Interaction,
  type Message,
  MessageFlags,
} from "discord.js";
import { type ArgValues, parseArgs, usageOf } from "./args";
import { CommandContext } from "./context";
import type { Kami } from "./kami";
import type { Command, CommandOption, SubcommandDef } from "./types";
import { errorMessage } from "./util";

const cooldowns = new Map<string, number>();

function requiredLevel(command: Command, sub: SubcommandDef | null): PermLevel {
  return sub?.level ?? command.level;
}

function allowed(kami: Kami, member: GuildMember, channelId: string, command: Command, sub: SubcommandDef | null): { ok: boolean; level: PermLevel; reason?: string } {
  const level = kami.perms.levelOf(member);
  const rolePerms = kami.perms.rolePermsOf(member);
  const needed = requiredLevel(command, sub);
  const flagOk = command.flag === "giveaway" && hasGiveawayPerm(level, rolePerms);
  if (level < needed && !flagOk) return { ok: false, level, reason: `Permission requise : **${PERM_LABELS[needed]}**.` };
  if (needed === PermLevel.Public && level < PermLevel.Mods && !kami.perms.isPublicChannel(member.guild.id, channelId)) {
    return { ok: false, level, reason: "Les commandes publiques ne sont pas autorisées dans ce salon." };
  }
  return { ok: true, level };
}

function onCooldown(command: Command, userId: string, level: PermLevel): number {
  if (!command.cooldownMs || level >= PermLevel.Admin) return 0;
  const key = `${command.name}:${userId}`;
  const until = cooldowns.get(key) ?? 0;
  if (until > Date.now()) return until - Date.now();
  cooldowns.set(key, Date.now() + command.cooldownMs);
  return 0;
}

async function logUsage(kami: Kami, ctx: CommandContext, path: string, raw: string): Promise<void> {
  if (!kami.settings.section(ctx.guild.id, "logs").logCommandUsage) return;
  await kami.logger.log({
    guildId: ctx.guild.id,
    category: "bot",
    event: "command",
    summary: `${ctx.user.tag} a utilisé \`${ctx.source === "slash" ? "/" : ctx.prefix}${path}${raw ? ` ${raw}` : ""}\` dans <#${ctx.channel.id}>`.slice(0, 1000),
    actorId: ctx.user.id,
    channelId: ctx.channel.id,
    data: { command: ctx.command.name, sub: ctx.subcommand?.name ?? null, source: ctx.source },
  });
}

async function execute(kami: Kami, ctx: CommandContext, run: SubcommandDef["run"], path: string, raw: string): Promise<void> {
  try {
    await run(ctx);
    await logUsage(kami, ctx, path, raw);
  } catch (err) {
    kami.log.error({ err, command: path, guildId: ctx.guild.id }, "Erreur de commande");
    await ctx.error(`Une erreur est survenue : ${errorMessage(err).slice(0, 300)}`).catch(() => {});
  }
}

export async function handleMessage(kami: Kami, message: Message): Promise<void> {
  if (!message.inGuild() || message.author.bot || message.webhookId) return;
  if (kami.perms.isBlacklisted(message.author.id)) return;
  const settings = kami.settings.section(message.guildId, "general");
  const prefix = settings.prefix;
  const mention = new RegExp(`^<@!?${kami.client.user!.id}>\\s*`);
  let body: string;
  if (message.content.startsWith(prefix)) body = message.content.slice(prefix.length);
  else if (mention.test(message.content)) {
    body = message.content.replace(mention, "");
    if (!body.trim()) {
      await message.reply({ content: `Mon préfixe ici est \`${prefix}\`. Essaie \`${prefix}help\` ou \`/help\`.`, allowedMentions: { repliedUser: false } }).catch(() => {});
      return;
    }
  } else return;

  const trimmed = body.trimStart();
  const nameMatch = trimmed.match(/^(\S+)/);
  if (!nameMatch) return;
  const name = nameMatch[1]!;
  let rest = trimmed.slice(name.length).trimStart();
  const command = kami.registry.get(name);
  if (!command) {
    for (const hook of kami.unknownCommandHooks) if (await hook(message, name.toLowerCase(), rest)) return;
    return;
  }
  const member = message.member ?? (await message.guild.members.fetch(message.author.id).catch(() => null));
  if (!member) return;

  let sub: SubcommandDef | null = null;
  let options: CommandOption[] = command.options ?? [];
  let path = command.name;
  if (command.subcommands?.length) {
    const subName = rest.match(/^(\S+)/)?.[1]?.toLowerCase();
    sub = command.subcommands.find((s) => s.name === subName || s.aliases?.includes(subName ?? "")) ?? null;
    if (sub) rest = rest.slice(subName!.length).trimStart();
    else if (command.defaultSubcommand) sub = command.subcommands.find((s) => s.name === command.defaultSubcommand) ?? null;
    if (!sub) {
      const subs = command.subcommands.map((s) => `\`${prefix}${command.name} ${s.name}\` — ${s.description}`).join("\n");
      await message.reply({ embeds: [kami.embeds.info(message.guildId, `**Sous-commandes de \`${command.name}\` :**\n${subs}`)], allowedMentions: { repliedUser: false } }).catch(() => {});
      return;
    }
    options = sub.options ?? [];
    path = `${command.name} ${sub.name}`;
  }

  const check = allowed(kami, member, message.channelId, command, sub);
  if (!check.ok) {
    if (!settings.silentPermissionErrors) {
      await message.reply({ embeds: [kami.embeds.error(message.guildId, check.reason!)], allowedMentions: { repliedUser: false } }).catch(() => {});
    }
    return;
  }
  const wait = onCooldown(command, member.id, check.level);
  if (wait) {
    await message.reply({ embeds: [kami.embeds.warn(message.guildId, `Patiente encore ${Math.ceil(wait / 1000)} s.`)], allowedMentions: { repliedUser: false } }).catch(() => {});
    return;
  }

  const parsed = await parseArgs(options, rest, message.guild);
  if (parsed.error) {
    const usage = usageOf(prefix, path, options);
    await message.reply({ embeds: [kami.embeds.error(message.guildId, `${parsed.error}\nUtilisation : \`${usage}\``)], allowedMentions: { repliedUser: false } }).catch(() => {});
    return;
  }

  const ctx = new CommandContext(
    kami,
    message.guild,
    member,
    message.channel as GuildTextBasedChannel,
    command,
    sub,
    check.level,
    kami.perms.rolePermsOf(member),
    parsed.values,
    prefix,
    message,
    null,
  );
  const run = sub?.run ?? command.run;
  if (!run) return;
  if (settings.deleteCommandMessages) message.delete().catch(() => {});
  await execute(kami, ctx, run, path, rest);
}

async function slashValues(interaction: ChatInputCommandInteraction<"cached">, options: CommandOption[]): Promise<{ values: ArgValues; error?: string }> {
  const values: ArgValues = {};
  const guild = interaction.guild;
  for (const o of options) {
    const opt = interaction.options.get(o.name);
    if (!opt) continue;
    switch (o.type) {
      case "member": {
        const user = opt.user;
        const member = user ? await guild.members.fetch(user.id).catch(() => null) : null;
        if (!member) return { values, error: `${user?.tag ?? "Ce membre"} n'est pas sur le serveur.` };
        values[o.name] = member;
        break;
      }
      case "user":
        values[o.name] = opt.user ?? null;
        break;
      case "role":
        values[o.name] = opt.role ? guild.roles.cache.get(opt.role.id) ?? null : null;
        break;
      case "channel":
        values[o.name] = opt.channel ? guild.channels.cache.get(opt.channel.id) ?? null : null;
        break;
      case "duration": {
        const ms = parseDuration(String(opt.value ?? ""));
        if (ms === null) return { values, error: `Durée invalide pour \`${o.name}\` (ex : 10m, 2h, 7d).` };
        values[o.name] = ms;
        break;
      }
      case "string":
        values[o.name] = o.choices ? (o.choices.find((c) => String(c.value) === String(opt.value))?.value ?? opt.value) : opt.value;
        break;
      default:
        values[o.name] = opt.value;
    }
  }
  return { values };
}

export async function handleInteraction(kami: Kami, interaction: Interaction): Promise<void> {
  if (!interaction.inCachedGuild()) {
    if (interaction.isRepliable()) await interaction.reply({ content: "Fucord ne fonctionne que sur un serveur.", flags: MessageFlags.Ephemeral }).catch(() => {});
    return;
  }
  if (kami.perms.isBlacklisted(interaction.user.id)) {
    if (interaction.isRepliable()) await interaction.reply({ content: "Accès refusé.", flags: MessageFlags.Ephemeral }).catch(() => {});
    return;
  }

  if (interaction.isChatInputCommand()) {
    const target = kami.registry.resolveSlash(interaction);
    if (!target) return;
    const { command, sub } = target;
    const check = allowed(kami, interaction.member, interaction.channelId, command, sub);
    if (!check.ok) {
      await interaction.reply({ embeds: [kami.embeds.error(interaction.guildId, check.reason!)], flags: MessageFlags.Ephemeral });
      return;
    }
    const wait = onCooldown(command, interaction.user.id, check.level);
    if (wait) {
      await interaction.reply({ embeds: [kami.embeds.warn(interaction.guildId, `Patiente encore ${Math.ceil(wait / 1000)} s.`)], flags: MessageFlags.Ephemeral });
      return;
    }
    const options = sub?.options ?? command.options ?? [];
    const parsed = await slashValues(interaction, options);
    if (parsed.error) {
      await interaction.reply({ embeds: [kami.embeds.error(interaction.guildId, parsed.error)], flags: MessageFlags.Ephemeral });
      return;
    }
    const channel = interaction.channel;
    if (!channel) return;
    const ctx = new CommandContext(
      kami,
      interaction.guild,
      interaction.member,
      channel,
      command,
      sub,
      check.level,
      kami.perms.rolePermsOf(interaction.member),
      parsed.values,
      kami.settings.section(interaction.guildId, "general").prefix,
      null,
      interaction,
    );
    const run = sub?.run ?? command.run;
    if (!run) return;
    await execute(kami, ctx, run, sub ? `${command.name} ${sub.name}` : command.name, "");
    return;
  }

  if (interaction.isContextMenuCommand()) {
    const def = kami.registry.contextMenus.find((m) => m.name === interaction.commandName);
    if (!def) return;
    if (kami.perms.levelOf(interaction.member) < def.level) {
      await interaction.reply({ embeds: [kami.embeds.error(interaction.guildId, `Permission requise : **${PERM_LABELS[def.level]}**.`)], flags: MessageFlags.Ephemeral });
      return;
    }
    try {
      await def.run(interaction as never, kami);
    } catch (err) {
      kami.log.error({ err, menu: def.name }, "Erreur de menu contextuel");
      const payload = { embeds: [kami.embeds.error(interaction.guildId, errorMessage(err).slice(0, 300))], flags: MessageFlags.Ephemeral } as const;
      if (interaction.deferred || interaction.replied) await interaction.followUp(payload).catch(() => {});
      else await interaction.reply(payload).catch(() => {});
    }
    return;
  }

  if (interaction.isButton() || interaction.isAnySelectMenu() || interaction.isModalSubmit()) {
    const route = kami.components.resolve(interaction.customId);
    if (!route) return;
    try {
      await route.handler(interaction, route.args, kami);
    } catch (err) {
      kami.log.error({ err, customId: interaction.customId }, "Erreur de composant");
      const payload = { embeds: [kami.embeds.error(interaction.guildId, errorMessage(err).slice(0, 300))], flags: MessageFlags.Ephemeral } as const;
      if (interaction.deferred || interaction.replied) await interaction.followUp(payload).catch(() => {});
      else await interaction.reply(payload).catch(() => {});
    }
  }
}
