import { PermLevel } from "@kami/core";
import { type RolemenuOption, rolemenus } from "@kami/core/db";
import {
  ActionRowBuilder,
  type AnySelectMenuInteraction,
  ButtonBuilder,
  type ButtonInteraction,
  ButtonStyle,
  ChannelType,
  type Guild,
  type GuildMember,
  type MessageReaction,
  MessageFlags,
  type PartialMessageReaction,
  type PartialUser,
  type Role,
  StringSelectMenuBuilder,
  type User,
} from "discord.js";
import { and, eq } from "drizzle-orm";
import { cid } from "../../framework/components";
import type { Kami } from "../../framework/kami";
import type { Command } from "../../framework/types";
import { chunk } from "../../framework/util";
import { icon, iconEmoji } from "../../ui/icons";
import { card, type Row } from "../../ui/v2";
import { emojiKey, isEmoji } from "./logic";
import { assignableRoleError, canAssign, communityCard, ephemeralNote, sendableChannel, upgradePayload, v2Message } from "./shared";

type MenuRow = typeof rolemenus.$inferSelect;

function getMenu(kami: Kami, guildId: string, id: number): MenuRow | undefined {
  return kami.db.select().from(rolemenus).where(and(eq(rolemenus.id, id), eq(rolemenus.guildId, guildId))).get();
}

const MODE_HINT: Record<MenuRow["mode"], string> = {
  buttons: "Clique sur un bouton pour prendre ou retirer le rôle.",
  select: "Choisis tes rôles dans le menu ; décoche pour les retirer.",
  reactions: "Ajoute une réaction pour prendre le rôle, retire-la pour le perdre.",
};

function render(kami: Kami, menu: MenuRow) {
  const lines = menu.options.map((o) => `${o.emoji ?? icon("verified")} <@&${o.roleId}>${o.description ? `\n-# ${o.description}` : ""}`);
  let rows: Row[] = [];
  if (menu.mode === "select") {
    const select = new StringSelectMenuBuilder()
      .setCustomId(cid("rm", menu.id))
      .setPlaceholder(menu.exclusive ? "Choisis ton rôle…" : "Choisis tes rôles…")
      .setMinValues(0)
      .setMaxValues(menu.exclusive ? 1 : Math.max(1, Math.min(menu.maxValues, menu.options.length)))
      .addOptions(menu.options.map((o) => ({ label: o.label.slice(0, 100), value: o.roleId, emoji: o.emoji || undefined, description: o.description?.slice(0, 100) })));
    rows = [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select)];
  } else if (menu.mode === "buttons") {
    const buttons = menu.options.map((o) => {
      const b = new ButtonBuilder().setCustomId(cid("rm", menu.id, o.roleId)).setLabel(o.label.slice(0, 80)).setStyle(ButtonStyle.Secondary);
      b.setEmoji(o.emoji || iconEmoji("verified"));
      return b;
    });
    rows = chunk(buttons, 5).map((row) => new ActionRowBuilder<ButtonBuilder>().addComponents(row));
  }
  const view = communityCard(kami, menu.guildId, {
    icon: "users",
    eyebrow: menu.exclusive ? "Rôles · un seul choix" : "Rôles en libre-service",
    title: menu.title,
    description: menu.description ?? undefined,
    body: [lines.join("\n") || "—", `-# ${MODE_HINT[menu.mode]}`],
    rows,
  });
  return v2Message([view]);
}

export async function publishRolemenu(kami: Kami, guild: Guild, id: number, channelId?: string): Promise<{ messageId: string; channelId: string }> {
  const menu = getMenu(kami, guild.id, id);
  if (!menu) throw new Error(`Rolemenu #${id} introuvable.`);
  if (!menu.options.length) throw new Error("Ajoute au moins un rôle avant de publier.");
  if (menu.mode === "reactions" && menu.options.some((o) => !o.emoji)) throw new Error("En mode réactions, chaque rôle doit avoir un emoji.");
  const targetId = channelId ?? menu.channelId;
  const channel = sendableChannel(guild, targetId);
  if (!channel) throw new Error("Salon introuvable ou je ne peux pas y écrire.");
  const payload = render(kami, menu);
  let message = null;
  if (menu.messageId && menu.channelId === channel.id) {
    const old = await channel.messages.fetch(menu.messageId).catch(() => null);
    if (old) {
      message = await old.edit(upgradePayload(old, payload)).catch(() => null);
      if (!message) await old.delete().catch(() => {});
    }
  } else if (menu.messageId) {
    const oldChannel = guild.channels.cache.get(menu.channelId);
    if (oldChannel?.isTextBased()) await oldChannel.messages.delete(menu.messageId).catch(() => {});
  }
  message ??= await channel.send(payload);
  if (menu.mode === "reactions") {
    await message.reactions.removeAll().catch(() => {});
    for (const o of menu.options) await message.react(o.emoji!).catch(() => {});
  }
  kami.db.update(rolemenus).set({ channelId: channel.id, messageId: message.id }).where(eq(rolemenus.id, id)).run();
  return { messageId: message.id, channelId: channel.id };
}

function menuRoles(guild: Guild, menu: MenuRow): Role[] {
  return menu.options.map((o) => guild.roles.cache.get(o.roleId)).filter((r): r is Role => !!r && canAssign(r));
}

async function toggleRole(member: GuildMember, menu: MenuRow, roleId: string, add?: boolean): Promise<string> {
  const role = member.guild.roles.cache.get(roleId);
  if (!role || !canAssign(role)) return "Ce rôle n'est plus disponible.";
  const has = member.roles.cache.has(roleId);
  const shouldAdd = add ?? !has;
  if (shouldAdd && !has) {
    if (menu.exclusive) {
      const others = menuRoles(member.guild, menu).filter((r) => r.id !== roleId && member.roles.cache.has(r.id));
      if (others.length) await member.roles.remove(others, `Rolemenu #${menu.id} (exclusif)`);
    }
    await member.roles.add(role, `Rolemenu #${menu.id}`);
    return `${icon("ok")} Rôle ${role} ajouté.`;
  }
  if (!shouldAdd && has) {
    await member.roles.remove(role, `Rolemenu #${menu.id}`);
    return `${icon("userMinus")} Rôle ${role} retiré.`;
  }
  return `${icon("info")} Rien à changer.`;
}

function roleNote(text: string) {
  return { components: [communityNote(text)], flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral, allowedMentions: { parse: [] as never[] } };
}

function communityNote(text: string) {
  return card({ accent: "community", body: [text] });
}

export async function onRolemenuComponent(kami: Kami, interaction: ButtonInteraction<"cached"> | AnySelectMenuInteraction<"cached">, args: string[]): Promise<void> {
  const menu = getMenu(kami, interaction.guildId, Number(args[0]));
  if (!menu) {
    await interaction.reply(ephemeralNote("info", "Ce menu n'existe plus."));
    return;
  }
  if (interaction.isButton()) {
    await interaction.reply(roleNote(await toggleRole(interaction.member, menu, args[1]!)));
    return;
  }
  const selected = new Set(interaction.values);
  const roles = menuRoles(interaction.guild, menu);
  const add = roles.filter((r) => selected.has(r.id) && !interaction.member.roles.cache.has(r.id));
  const remove = roles.filter((r) => !selected.has(r.id) && interaction.member.roles.cache.has(r.id));
  if (remove.length) await interaction.member.roles.remove(remove, `Rolemenu #${menu.id}`);
  if (add.length) await interaction.member.roles.add(add, `Rolemenu #${menu.id}`);
  const parts = [add.length ? `${icon("ok")} Ajouté : ${add.join(", ")}` : "", remove.length ? `${icon("userMinus")} Retiré : ${remove.join(", ")}` : ""].filter(Boolean);
  await interaction.reply(roleNote(parts.join("\n") || `${icon("info")} Rien à changer.`));
}

export async function onRolemenuReaction(kami: Kami, reaction: MessageReaction | PartialMessageReaction, user: User | PartialUser, added: boolean): Promise<void> {
  if (user.bot) return;
  const full = reaction.partial ? await reaction.fetch().catch(() => null) : reaction;
  if (!full?.message.guildId) return;
  const menu = kami.db.select().from(rolemenus).where(eq(rolemenus.messageId, full.message.id)).get();
  if (!menu || menu.mode !== "reactions") return;
  const key = full.emoji.id ?? full.emoji.name?.replace(/️/g, "") ?? "";
  const option = menu.options.find((o) => o.emoji && emojiKey(o.emoji) === key);
  if (!option) return;
  const guild = kami.client.guilds.cache.get(full.message.guildId);
  const member = await guild?.members.fetch(user.id).catch(() => null);
  if (!member) return;
  await toggleRole(member, menu, option.roleId, added).catch((err) => kami.log.warn({ err, menuId: menu.id }, "Rolemenu (réaction) impossible"));
}

export function rolemenuCommand(): Command {
  const idOpt = { name: "id", description: "Numéro du rolemenu", type: "integer" as const, required: true, min: 1 };
  return {
    name: "rolemenu",
    aliases: ["rm"],
    description: "Menus de rôles en libre-service (boutons, menu déroulant ou réactions)",
    category: "communaute",
    level: PermLevel.Owner,
    slash: { group: "community" },
    defaultSubcommand: "list",
    subcommands: [
      {
        name: "create",
        description: "Crée un rolemenu",
        options: [{ name: "titre", description: "Titre du menu", type: "string", required: true, rest: true }],
        async run(ctx) {
          const row = ctx.kami.db.insert(rolemenus).values({ guildId: ctx.guild.id, channelId: ctx.channel.id, mode: "buttons", title: ctx.string("titre")!.slice(0, 256) }).returning().get();
          return ctx.success(`Rolemenu **#${row.id}** créé. Ajoute des rôles avec \`${ctx.prefix}rolemenu addrole ${row.id} @rôle [emoji] [libellé]\` puis publie-le avec \`${ctx.prefix}rolemenu publish ${row.id}\`.`);
        },
      },
      {
        name: "addrole",
        description: "Ajoute un rôle au menu",
        options: [
          idOpt,
          { name: "role", description: "Rôle", type: "role", required: true },
          { name: "emoji", description: "Emoji", type: "string" },
          { name: "libelle", description: "Libellé (par défaut : nom du rôle)", type: "string", rest: true },
        ],
        async run(ctx) {
          const menu = getMenu(ctx.kami, ctx.guild.id, ctx.number("id")!);
          if (!menu) return ctx.error("Rolemenu introuvable.");
          const role = ctx.role("role")!;
          const err = assignableRoleError(ctx.guild, role);
          if (err) return ctx.error(err);
          if (menu.options.length >= 25) return ctx.error("25 rôles maximum par menu.");
          if (menu.options.some((o) => o.roleId === role.id)) return ctx.error(`${role} est déjà dans ce menu.`);
          let emoji = ctx.string("emoji") ?? undefined;
          let label = ctx.string("libelle") ?? undefined;
          if (emoji && !isEmoji(emoji)) {
            label = [emoji, label].filter(Boolean).join(" ");
            emoji = undefined;
          }
          const option: RolemenuOption = { roleId: role.id, label: (label ?? role.name).slice(0, 80), emoji };
          ctx.kami.db.update(rolemenus).set({ options: [...menu.options, option] }).where(eq(rolemenus.id, menu.id)).run();
          return ctx.success(`${role} ajouté au rolemenu #${menu.id}.${menu.messageId ? " Republie-le pour mettre à jour le message." : ""}`);
        },
      },
      {
        name: "removerole",
        description: "Retire un rôle du menu",
        options: [idOpt, { name: "role", description: "Rôle", type: "role", required: true }],
        async run(ctx) {
          const menu = getMenu(ctx.kami, ctx.guild.id, ctx.number("id")!);
          if (!menu) return ctx.error("Rolemenu introuvable.");
          const role = ctx.role("role")!;
          if (!menu.options.some((o) => o.roleId === role.id)) return ctx.error(`${role} n'est pas dans ce menu.`);
          ctx.kami.db.update(rolemenus).set({ options: menu.options.filter((o) => o.roleId !== role.id) }).where(eq(rolemenus.id, menu.id)).run();
          return ctx.success(`${role} retiré du rolemenu #${menu.id}.`);
        },
      },
      {
        name: "mode",
        description: "Type d'interaction",
        options: [
          idOpt,
          {
            name: "mode",
            description: "Mode",
            type: "string",
            required: true,
            choices: [
              { name: "buttons", value: "buttons" },
              { name: "select", value: "select" },
              { name: "reactions", value: "reactions" },
            ],
          },
        ],
        async run(ctx) {
          const menu = getMenu(ctx.kami, ctx.guild.id, ctx.number("id")!);
          if (!menu) return ctx.error("Rolemenu introuvable.");
          ctx.kami.db.update(rolemenus).set({ mode: ctx.string("mode") as MenuRow["mode"] }).where(eq(rolemenus.id, menu.id)).run();
          return ctx.success(`Mode du rolemenu #${menu.id} : **${ctx.string("mode")}**.`);
        },
      },
      {
        name: "exclusive",
        description: "Un seul rôle du menu à la fois",
        options: [idOpt, { name: "etat", description: "on / off", type: "boolean", required: true }],
        async run(ctx) {
          const menu = getMenu(ctx.kami, ctx.guild.id, ctx.number("id")!);
          if (!menu) return ctx.error("Rolemenu introuvable.");
          ctx.kami.db.update(rolemenus).set({ exclusive: ctx.boolean("etat")! }).where(eq(rolemenus.id, menu.id)).run();
          return ctx.success(`Rolemenu #${menu.id} ${ctx.boolean("etat") ? "exclusif" : "à choix multiples"}.`);
        },
      },
      {
        name: "description",
        description: "Texte affiché au-dessus des rôles",
        options: [idOpt, { name: "texte", description: "Description", type: "string", required: true, rest: true }],
        async run(ctx) {
          const menu = getMenu(ctx.kami, ctx.guild.id, ctx.number("id")!);
          if (!menu) return ctx.error("Rolemenu introuvable.");
          ctx.kami.db.update(rolemenus).set({ description: ctx.string("texte")!.slice(0, 2000) }).where(eq(rolemenus.id, menu.id)).run();
          return ctx.success("Description mise à jour.");
        },
      },
      {
        name: "publish",
        description: "Publie (ou met à jour) le menu",
        options: [idOpt, { name: "salon", description: "Salon (par défaut : ici)", type: "channel", channelTypes: [ChannelType.GuildText, ChannelType.GuildAnnouncement] }],
        async run(ctx) {
          const res = await publishRolemenu(ctx.kami, ctx.guild, ctx.number("id")!, ctx.channelArg("salon")?.id ?? ctx.channel.id);
          return ctx.success(`Rolemenu publié dans <#${res.channelId}>.`, true);
        },
      },
      {
        name: "list",
        description: "Liste les rolemenus",
        async run(ctx) {
          const rows = ctx.kami.db.select().from(rolemenus).where(eq(rolemenus.guildId, ctx.guild.id)).all();
          const modes: Record<MenuRow["mode"], string> = { buttons: "boutons", select: "menu", reactions: "réactions" };
          const lines = rows.map(
            (m) =>
              `**#${m.id}** · ${m.title}\n-# ${modes[m.mode]}${m.exclusive ? " · exclusif" : ""} · ${m.options.length} rôle${m.options.length > 1 ? "s" : ""} · ${m.messageId ? `publié dans <#${m.channelId}>` : "non publié"}`,
          );
          return ctx.cards({
            icon: "users",
            eyebrow: "Communauté",
            title: "Rolemenus",
            body: [lines.join("\n") || `${icon("info")} Aucun rolemenu. \`${ctx.prefix}rolemenu create <titre>\``],
          });
        },
      },
      {
        name: "delete",
        description: "Supprime un rolemenu et son message",
        options: [idOpt],
        async run(ctx) {
          const menu = getMenu(ctx.kami, ctx.guild.id, ctx.number("id")!);
          if (!menu) return ctx.error("Rolemenu introuvable.");
          if (menu.messageId) {
            const ch = ctx.guild.channels.cache.get(menu.channelId);
            if (ch?.isTextBased()) await ch.messages.delete(menu.messageId).catch(() => {});
          }
          ctx.kami.db.delete(rolemenus).where(eq(rolemenus.id, menu.id)).run();
          return ctx.success(`Rolemenu #${menu.id} supprimé.`);
        },
      },
    ],
  };
}
