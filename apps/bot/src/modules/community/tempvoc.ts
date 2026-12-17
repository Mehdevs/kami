import { PermLevel, renderTemplate } from "@kami/core";
import { tempvocChannels } from "@kami/core/db";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  type Guild,
  type GuildMember,
  LabelBuilder,
  MessageFlags,
  ModalBuilder,
  type OverwriteData,
  PermissionFlagsBits,
  TextInputBuilder,
  TextInputStyle,
  UserSelectMenuBuilder,
  type VoiceBasedChannel,
  type VoiceState,
} from "discord.js";
import { eq } from "drizzle-orm";
import { cid } from "../../framework/components";
import type { Kami } from "../../framework/kami";
import type { Command, ComponentInteraction } from "../../framework/types";
import { icon, iconEmoji, type IconName } from "../../ui/icons";
import { note, type NoteKind } from "../../ui/v2";
import { chan, communityCard, ephemeralNote, onOff, v2Message } from "./shared";

const creating = new Set<string>();

function ownerOf(kami: Kami, channelId: string): string | null {
  return kami.db.select().from(tempvocChannels).where(eq(tempvocChannels.channelId, channelId)).get()?.ownerId ?? null;
}

function botCanManage(guild: Guild): boolean {
  return !!guild.members.me?.permissions.has([PermissionFlagsBits.ManageChannels, PermissionFlagsBits.MoveMembers]);
}

function panel(kami: Kami, guildId: string, channelId: string, ownerId: string) {
  const b = (action: string, label: string, emoji: IconName, style = ButtonStyle.Secondary) =>
    new ButtonBuilder().setCustomId(cid("tv", action, channelId)).setLabel(label).setEmoji(iconEmoji(emoji)).setStyle(style);
  const view = communityCard(kami, guildId, {
    icon: "voice",
    eyebrow: "Vocal temporaire",
    title: "Ton salon vocal",
    description: `${icon("crown")} Propriétaire · <@${ownerId}>\nGère ton salon avec les boutons ci-dessous. Il disparaît tout seul dès qu'il est vide.`,
    rows: [
      new ActionRowBuilder<ButtonBuilder>().addComponents(b("lock", "Verrouiller", "lock"), b("unlock", "Ouvrir", "unlock"), b("hide", "Masquer", "eye"), b("show", "Afficher", "globe")),
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        b("limit", "Places", "users"),
        b("rename", "Renommer", "edit"),
        b("kick", "Expulser", "leave", ButtonStyle.Danger),
        b("claim", "Récupérer", "crown"),
      ),
    ],
  });
  return v2Message([view]);
}

async function deleteTempvoc(kami: Kami, channel: VoiceBasedChannel | null, channelId: string): Promise<void> {
  if (channel) await channel.delete("Vocal temporaire vide").catch(() => {});
  kami.db.delete(tempvocChannels).where(eq(tempvocChannels.channelId, channelId)).run();
}

async function createFor(kami: Kami, member: GuildMember): Promise<void> {
  const guild = member.guild;
  const s = kami.settings.section(guild.id, "tempvoc");
  if (!botCanManage(guild) || creating.has(member.id)) return;
  const existing = kami.db.select().from(tempvocChannels).where(eq(tempvocChannels.ownerId, member.id)).all().find((r) => r.guildId === guild.id);
  if (existing) {
    const ch = guild.channels.cache.get(existing.channelId);
    if (ch?.isVoiceBased()) {
      await member.voice.setChannel(ch).catch(() => {});
      return;
    }
    kami.db.delete(tempvocChannels).where(eq(tempvocChannels.channelId, existing.channelId)).run();
  }
  creating.add(member.id);
  try {
    const hub = guild.channels.cache.get(s.hubChannelId ?? "");
    const parentId = s.categoryId ?? hub?.parentId ?? null;
    const parent = parentId ? guild.channels.cache.get(parentId) : null;
    const inherited: OverwriteData[] =
      parent && parent.type === ChannelType.GuildCategory
        ? parent.permissionOverwrites.cache.map((o) => ({ id: o.id, allow: o.allow, deny: o.deny, type: o.type }))
        : [];
    const ownerAllow = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak, PermissionFlagsBits.MoveMembers, PermissionFlagsBits.PrioritySpeaker];
    const meAllow = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.MoveMembers, PermissionFlagsBits.SendMessages];
    const channel = await guild.channels.create({
      name: renderTemplate(s.nameTemplate, { user: member.displayName, "user.tag": member.user.tag }).slice(0, 100) || member.displayName,
      type: ChannelType.GuildVoice,
      parent: parent?.type === ChannelType.GuildCategory ? parent.id : null,
      userLimit: s.defaultLimit,
      permissionOverwrites: [...inherited.filter((o) => o.id !== member.id && o.id !== guild.members.me!.id), { id: member.id, allow: ownerAllow }, { id: guild.members.me!.id, allow: meAllow }],
      reason: `Vocal temporaire de ${member.user.tag}`,
    });
    kami.db.insert(tempvocChannels).values({ channelId: channel.id, guildId: guild.id, ownerId: member.id }).run();
    const moved = await member.voice.setChannel(channel).then(() => true).catch(() => false);
    if (!moved) {
      await deleteTempvoc(kami, channel, channel.id);
      return;
    }
    await channel.send(panel(kami, guild.id, channel.id, member.id)).catch(() => {});
  } catch (err) {
    kami.log.warn({ err, guildId: guild.id }, "Création de vocal temporaire impossible");
  } finally {
    creating.delete(member.id);
  }
}

export async function onTempvocVoiceUpdate(kami: Kami, oldState: VoiceState, newState: VoiceState): Promise<void> {
  const guild = newState.guild;
  const s = kami.settings.section(guild.id, "tempvoc");
  if (oldState.channelId && oldState.channelId !== newState.channelId) {
    const old = oldState.channel;
    if (ownerOf(kami, oldState.channelId) && (!old || old.members.filter((m) => !m.user.bot).size === 0)) {
      await deleteTempvoc(kami, old, oldState.channelId);
    }
  }
  if (s.enabled && s.hubChannelId && newState.channelId === s.hubChannelId && newState.member && !newState.member.user.bot) {
    await createFor(kami, newState.member);
  }
}

export async function cleanupTempvocs(kami: Kami): Promise<void> {
  for (const row of kami.db.select().from(tempvocChannels).all()) {
    const guild = kami.client.guilds.cache.get(row.guildId);
    if (!guild) continue;
    const ch = guild.channels.cache.get(row.channelId);
    if (!ch || !ch.isVoiceBased()) {
      kami.db.delete(tempvocChannels).where(eq(tempvocChannels.channelId, row.channelId)).run();
      continue;
    }
    if (ch.members.filter((m) => !m.user.bot).size === 0) await deleteTempvoc(kami, ch, ch.id);
  }
}

export async function onTempvocComponent(kami: Kami, interaction: ComponentInteraction, args: string[]): Promise<void> {
  if (!interaction.inCachedGuild()) return;
  const [action, channelId] = args as [string, string];
  const channel = interaction.guild.channels.cache.get(channelId);
  const ownerId = ownerOf(kami, channelId);
  const reply = (text: string, kind: NoteKind = "success") =>
    interaction.deferred || interaction.replied ? interaction.followUp(ephemeralNote(kind, text)) : interaction.reply(ephemeralNote(kind, text));
  const refuse = (text: string) => reply(text, "error");
  if (!channel?.isVoiceBased() || !ownerId) {
    await refuse("Ce salon temporaire n'existe plus.");
    return;
  }
  const isAdmin = kami.perms.levelOf(interaction.member) >= PermLevel.Admin;
  if (action === "claim") {
    if (ownerId === interaction.user.id) return void (await reply("Tu es déjà propriétaire.", "info"));
    if (!isAdmin && channel.members.has(ownerId)) return void (await refuse("Le propriétaire est encore dans le salon."));
    if (!channel.members.has(interaction.user.id) && !isAdmin) return void (await refuse("Tu dois être dans le salon."));
    await channel.permissionOverwrites.delete(ownerId).catch(() => {});
    await channel.permissionOverwrites.edit(interaction.user.id, { ViewChannel: true, Connect: true, Speak: true, MoveMembers: true, PrioritySpeaker: true });
    kami.db.update(tempvocChannels).set({ ownerId: interaction.user.id }).where(eq(tempvocChannels.channelId, channelId)).run();
    return void (await reply(`${icon("crown")} Tu es maintenant propriétaire du salon.`));
  }
  if (ownerId !== interaction.user.id && !isAdmin) return void (await refuse("Seul le propriétaire du salon peut faire ça."));
  const everyone = interaction.guild.roles.everyone;

  switch (action) {
    case "lock":
      await channel.permissionOverwrites.edit(everyone, { Connect: false });
      return void (await reply(`${icon("lock")} Salon verrouillé : plus personne ne peut entrer.`));
    case "unlock":
      await channel.permissionOverwrites.edit(everyone, { Connect: null });
      return void (await reply(`${icon("unlock")} Salon ouvert à tous.`));
    case "hide":
      await channel.permissionOverwrites.edit(everyone, { ViewChannel: false });
      return void (await reply(`${icon("eye")} Salon masqué.`));
    case "show":
      await channel.permissionOverwrites.edit(everyone, { ViewChannel: null });
      return void (await reply(`${icon("globe")} Salon de nouveau visible.`));
    case "limit":
    case "rename": {
      if (!interaction.isButton()) return;
      const isLimit = action === "limit";
      const input = new TextInputBuilder()
        .setCustomId("value")
        .setStyle(TextInputStyle.Short)
        .setRequired(true)
        .setMaxLength(isLimit ? 2 : 100)
        .setValue(isLimit ? String(channel.userLimit) : channel.name);
      const modal = new ModalBuilder()
        .setCustomId(cid("tv", isLimit ? "limitm" : "renamem", channelId))
        .setTitle(isLimit ? "Limite de places" : "Renommer le salon")
        .addLabelComponents(new LabelBuilder().setLabel(isLimit ? "Nombre de places (0 = illimité)" : "Nouveau nom").setTextInputComponent(input));
      await interaction.showModal(modal);
      return;
    }
    case "limitm": {
      if (!interaction.isModalSubmit()) return;
      const n = Number.parseInt(interaction.fields.getTextInputValue("value"), 10);
      if (!Number.isInteger(n) || n < 0 || n > 99) return void (await refuse("Nombre invalide (0 à 99)."));
      await channel.setUserLimit(n);
      return void (await reply(`${icon("users")} ${n ? `Limite : ${n} place${n > 1 ? "s" : ""}.` : "Places illimitées."}`));
    }
    case "renamem": {
      if (!interaction.isModalSubmit()) return;
      const name = interaction.fields.getTextInputValue("value").trim().slice(0, 100);
      if (!name) return void (await refuse("Nom invalide."));
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const ok = await Promise.race([channel.setName(name).then(() => true), new Promise<boolean>((r) => setTimeout(() => r(false), 8000))]).catch(() => false);
      const result = ok
        ? note("success", `${icon("edit")} Salon renommé en **${name}**.`)
        : note("warn", "Discord limite les renommages (2 par 10 minutes) : réessaie plus tard.");
      return void (await interaction.editReply({ components: [result], flags: MessageFlags.IsComponentsV2 }));
    }
    case "kick": {
      if (!interaction.isButton()) return;
      const select = new UserSelectMenuBuilder().setCustomId(cid("tv", "kicksel", channelId)).setPlaceholder("Membre à expulser du salon").setMinValues(1).setMaxValues(1);
      const view = communityCard(kami, interaction.guildId, {
        accent: "warn",
        icon: "leave",
        title: "Expulser du salon",
        description: "Choisis le membre à déconnecter. Il ne pourra plus rejoindre ce salon.",
        rows: [new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(select)],
      });
      await interaction.reply({ components: [view], flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral });
      return;
    }
    case "kicksel": {
      if (!interaction.isUserSelectMenu()) return;
      const done = (kind: NoteKind, text: string) => interaction.update({ components: [note(kind, text)], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } });
      const targetId = interaction.values[0]!;
      if (targetId === interaction.user.id) return void (await done("error", "Tu ne peux pas t'expulser toi-même."));
      const target = channel.members.get(targetId);
      if (!target) return void (await done("error", "Ce membre n'est pas dans le salon."));
      if (kami.perms.levelOf(target) >= PermLevel.Admin && !isAdmin) return void (await done("error", "Impossible d'expulser ce membre."));
      await target.voice.disconnect(`Expulsé du vocal temporaire par ${interaction.user.tag}`).catch(() => {});
      await channel.permissionOverwrites.edit(targetId, { Connect: false }).catch(() => {});
      return void (await done("success", `${icon("leave")} <@${targetId}> a été expulsé du salon.`));
    }
  }
}

export function tempvocCommand(): Command {
  return {
    name: "tempvoc",
    description: "Vocaux temporaires : rejoindre le hub crée un vocal personnel",
    category: "communaute",
    level: PermLevel.Owner,
    slash: { group: "community" },
    defaultSubcommand: "config",
    subcommands: [
      {
        name: "setup",
        description: "Crée la catégorie et le salon hub si besoin, puis active",
        async run(ctx) {
          if (!botCanManage(ctx.guild)) return ctx.error("Il me faut les permissions **Gérer les salons** et **Déplacer des membres**.");
          const s = ctx.kami.settings.section(ctx.guild.id, "tempvoc");
          let category = s.categoryId ? ctx.guild.channels.cache.get(s.categoryId) : undefined;
          if (!category || category.type !== ChannelType.GuildCategory) {
            category = await ctx.guild.channels.create({ name: "Vocaux temporaires", type: ChannelType.GuildCategory, reason: "Setup tempvoc" });
          }
          let hub = s.hubChannelId ? ctx.guild.channels.cache.get(s.hubChannelId) : undefined;
          if (!hub || hub.type !== ChannelType.GuildVoice) {
            hub = await ctx.guild.channels.create({ name: "➕ Créer un vocal", type: ChannelType.GuildVoice, parent: category.id, reason: "Setup tempvoc" });
          }
          ctx.kami.settings.patch(ctx.guild.id, "tempvoc", { enabled: true, categoryId: category.id, hubChannelId: hub.id });
          return ctx.success(`Vocaux temporaires activés : rejoins ${hub} pour créer ton salon.`);
        },
      },
      {
        name: "config",
        description: "Affiche la configuration",
        async run(ctx) {
          const s = ctx.kami.settings.section(ctx.guild.id, "tempvoc");
          const active = ctx.kami.db.select().from(tempvocChannels).where(eq(tempvocChannels.guildId, ctx.guild.id)).all().length;
          return ctx.cards({
            icon: "voice",
            eyebrow: "Configuration",
            title: "Vocaux temporaires",
            description: `${onOff(s.enabled)}${s.hubChannelId ? ` · rejoindre ${chan(s.hubChannelId)} crée un salon` : ` · \`${ctx.prefix}tempvoc setup\` pour tout créer`}`,
            fields: [
              { name: "Hub", value: chan(s.hubChannelId), inline: true },
              { name: "Catégorie", value: chan(s.categoryId), inline: true },
              { name: "Nom", value: `\`${s.nameTemplate}\``, inline: true },
              { name: "Limite", value: s.defaultLimit ? `${s.defaultLimit} places` : "illimitée", inline: true },
              { name: "Salons actifs", value: String(active), inline: true },
            ],
          });
        },
      },
      {
        name: "hub",
        description: "Utilise un salon vocal existant comme hub",
        options: [{ name: "salon", description: "Salon vocal", type: "channel", required: true, channelTypes: [ChannelType.GuildVoice] }],
        async run(ctx) {
          const ch = ctx.channelArg("salon")!;
          ctx.kami.settings.patch(ctx.guild.id, "tempvoc", { hubChannelId: ch.id, enabled: true });
          return ctx.success(`Hub défini : ${ch}.`);
        },
      },
      {
        name: "category",
        description: "Catégorie où créer les vocaux",
        options: [{ name: "categorie", description: "Catégorie", type: "channel", required: true, channelTypes: [ChannelType.GuildCategory] }],
        async run(ctx) {
          const ch = ctx.channelArg("categorie")!;
          ctx.kami.settings.patch(ctx.guild.id, "tempvoc", { categoryId: ch.id });
          return ctx.success(`Catégorie définie : **${ch.name}**.`);
        },
      },
      {
        name: "name",
        description: "Modèle du nom des salons ({user})",
        options: [{ name: "modele", description: "Modèle, ex : 🎮 {user}", type: "string", required: true, rest: true }],
        async run(ctx) {
          ctx.kami.settings.patch(ctx.guild.id, "tempvoc", { nameTemplate: ctx.string("modele")!.slice(0, 100) });
          return ctx.success("Modèle de nom mis à jour.");
        },
      },
      {
        name: "limit",
        description: "Limite de places par défaut (0 = illimité)",
        options: [{ name: "places", description: "Places", type: "integer", required: true, min: 0, max: 99 }],
        async run(ctx) {
          ctx.kami.settings.patch(ctx.guild.id, "tempvoc", { defaultLimit: ctx.number("places")! });
          return ctx.success("Limite par défaut mise à jour.");
        },
      },
      {
        name: "off",
        description: "Désactive les vocaux temporaires",
        async run(ctx) {
          ctx.kami.settings.patch(ctx.guild.id, "tempvoc", { enabled: false });
          return ctx.success("Vocaux temporaires désactivés (les salons existants seront supprimés une fois vides).");
        },
      },
    ],
  };
}
