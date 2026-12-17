import { formatDuration, type LogCategory } from "@kami/core";
import {
  type AnyThreadChannel,
  AuditLogEvent,
  type AutoModerationActionExecution,
  AutoModerationActionType,
  type AutoModerationRule,
  ChannelType,
  type DMChannel,
  Events,
  ForumChannel,
  type Guild,
  type GuildAuditLogsEntry,
  type GuildBasedChannel,
  type GuildChannel,
  type GuildEmoji,
  type GuildScheduledEvent,
  type Invite,
  type PartialGuildScheduledEvent,
  type Role,
  type Sticker,
  type User,
} from "discord.js";
import type { Kami } from "../../framework/kami";
import { ts } from "../../framework/util";
import { clip, diffBits, diffFields, diffOverwrites, type FieldPair, formatOverwriteChange, formatValue, type OverwriteLike } from "./diff";
import { emit, executorOf, isSelf, logEmbed, type LogsState, who } from "./shared";

const CHANNEL_TYPES: Partial<Record<ChannelType, string>> = {
  [ChannelType.GuildText]: "Textuel",
  [ChannelType.GuildVoice]: "Vocal",
  [ChannelType.GuildCategory]: "Catégorie",
  [ChannelType.GuildAnnouncement]: "Annonces",
  [ChannelType.GuildStageVoice]: "Conférence",
  [ChannelType.GuildForum]: "Forum",
  [ChannelType.GuildMedia]: "Média",
  [ChannelType.PublicThread]: "Fil public",
  [ChannelType.PrivateThread]: "Fil privé",
  [ChannelType.AnnouncementThread]: "Fil d'annonce",
};

function overwritesOf(channel: GuildChannel): OverwriteLike[] {
  return channel.permissionOverwrites.cache.map((o) => ({ id: o.id, type: o.type, allow: o.allow.bitfield, deny: o.deny.bitfield }));
}

function changeLines(changes: { label: string; before: string; after: string }[]): { name: string; value: string }[] {
  return changes.map((c) => ({ name: c.label, value: clip(`${c.before} → ${c.after}`) }));
}

async function findExecutor(kami: Kami, state: LogsState, guildId: string, types: AuditLogEvent[], targetId?: string): Promise<User | null> {
  const entry = await state.audit.wait(guildId, types, (e) => !targetId || e.targetId === targetId, 2500);
  return executorOf(kami, entry);
}

interface SimpleLog {
  guild: Guild;
  category: LogCategory;
  event: string;
  title: string;
  summary: string;
  description?: string;
  executor?: User | null;
  targetId?: string | null;
  channelId?: string | null;
  parentId?: string | null;
  fields?: { name: string; value: string; inline?: boolean }[];
  color?: number;
  data?: Record<string, unknown>;
  ids?: Record<string, string | null | undefined>;
  thumbnail?: string | null;
}

async function simple(kami: Kami, o: SimpleLog): Promise<void> {
  const fields = [...(o.fields ?? [])];
  if (o.executor) fields.push({ name: "Par", value: who(o.executor), inline: true });
  await emit(
    kami,
    {
      guildId: o.guild.id,
      category: o.category,
      event: o.event,
      summary: clip(`${o.summary}${o.executor ? ` (par ${o.executor.tag})` : ""}`, 1000),
      actorId: o.executor?.id ?? null,
      targetId: o.targetId ?? null,
      channelId: o.channelId ?? null,
      data: o.data,
      embed: logEmbed(o.category, {
        title: o.title,
        description: o.description,
        author: o.executor ?? null,
        fields,
        color: o.color,
        thumbnail: o.thumbnail,
        ids: { ...(o.ids ?? {}), Exécuteur: o.executor?.id },
      }),
    },
    { channelId: o.channelId, parentId: o.parentId },
  );
}

async function onChannelCreate(kami: Kami, state: LogsState, channel: GuildBasedChannel): Promise<void> {
  const executor = await findExecutor(kami, state, channel.guild.id, [AuditLogEvent.ChannelCreate], channel.id);
  await simple(kami, {
    guild: channel.guild,
    category: "server",
    event: "channel_create",
    title: "📁 Salon créé",
    summary: `Salon créé : #${channel.name}`,
    description: `<#${channel.id}> (\`${channel.name}\`)`,
    executor,
    targetId: channel.id,
    fields: [
      { name: "Type", value: CHANNEL_TYPES[channel.type] ?? String(channel.type), inline: true },
      { name: "Catégorie", value: channel.parent ? channel.parent.name : "*aucune*", inline: true },
    ],
    ids: { Salon: channel.id },
  });
}

async function onChannelDelete(kami: Kami, state: LogsState, channel: GuildBasedChannel | DMChannel): Promise<void> {
  if (!("guild" in channel) || !channel.guild) return;
  const executor = await findExecutor(kami, state, channel.guild.id, [AuditLogEvent.ChannelDelete], channel.id);
  await simple(kami, {
    guild: channel.guild,
    category: "server",
    event: "channel_delete",
    title: "🗑️ Salon supprimé",
    summary: `Salon supprimé : #${channel.name}`,
    description: `\`#${channel.name}\``,
    executor,
    targetId: channel.id,
    color: 0xef4444,
    fields: [
      { name: "Type", value: CHANNEL_TYPES[channel.type] ?? String(channel.type), inline: true },
      { name: "Catégorie", value: channel.parent ? channel.parent.name : "*aucune*", inline: true },
    ],
    ids: { Salon: channel.id },
  });
}

async function onChannelUpdate(kami: Kami, state: LogsState, before: GuildBasedChannel | DMChannel, after: GuildBasedChannel | DMChannel): Promise<void> {
  if (!("guild" in after) || !after.guild || !("guild" in before)) return;
  if (after.isThread() || before.isThread()) return;
  const b = before as GuildChannel;
  const a = after as GuildChannel;
  const pairs: FieldPair[] = [
    { label: "Nom", before: b.name, after: a.name },
    { label: "Catégorie", before: b.parent?.name ?? null, after: a.parent?.name ?? null },
  ];
  if ("topic" in b && "topic" in a) pairs.push({ label: "Sujet", before: b.topic, after: a.topic });
  if ("nsfw" in b && "nsfw" in a) pairs.push({ label: "NSFW", before: b.nsfw, after: a.nsfw });
  if ("rateLimitPerUser" in b && "rateLimitPerUser" in a) {
    const slow = (v: unknown) => (Number(v) > 0 ? formatDuration(Number(v) * 1000) : null);
    pairs.push({ label: "Mode lent", before: slow(b.rateLimitPerUser), after: slow(a.rateLimitPerUser) });
  }
  if ("bitrate" in b && "bitrate" in a) pairs.push({ label: "Débit", before: b.bitrate, after: a.bitrate });
  if ("userLimit" in b && "userLimit" in a) pairs.push({ label: "Limite de membres", before: b.userLimit || null, after: a.userLimit || null });
  if (b instanceof ForumChannel && a instanceof ForumChannel) {
    pairs.push({ label: "Tags du forum", before: b.availableTags.map((t) => t.name).join(", "), after: a.availableTags.map((t) => t.name).join(", ") });
  }
  const changes = diffFields(pairs);
  const overwrites = diffOverwrites(overwritesOf(b), overwritesOf(a));
  if (!changes.length && !overwrites.length) return;
  const executor = await findExecutor(
    kami,
    state,
    a.guild.id,
    [AuditLogEvent.ChannelUpdate, AuditLogEvent.ChannelOverwriteCreate, AuditLogEvent.ChannelOverwriteUpdate, AuditLogEvent.ChannelOverwriteDelete],
    a.id,
  );
  const fields = changeLines(changes);
  if (overwrites.length) {
    fields.push({ name: "Permissions", value: clip(overwrites.map((o) => formatOverwriteChange(o, a.guild.id)).join("\n")) });
  }
  await simple(kami, {
    guild: a.guild,
    category: "server",
    event: "channel_update",
    title: "✏️ Salon modifié",
    summary: `Salon modifié : #${a.name} (${[...changes.map((c) => c.label), ...(overwrites.length ? ["permissions"] : [])].join(", ")})`,
    description: `<#${a.id}>`,
    executor,
    targetId: a.id,
    fields,
    data: { changes, overwrites: overwrites.map((o) => ({ ...o })) },
    ids: { Salon: a.id },
  });
}

async function onRoleCreate(kami: Kami, state: LogsState, role: Role): Promise<void> {
  const executor = await findExecutor(kami, state, role.guild.id, [AuditLogEvent.RoleCreate], role.id);
  await simple(kami, {
    guild: role.guild,
    category: "roles",
    event: "role_create",
    title: "🎭 Rôle créé",
    summary: `Rôle créé : @${role.name}`,
    description: `<@&${role.id}>`,
    executor,
    targetId: role.id,
    fields: [
      { name: "Couleur", value: role.hexColor, inline: true },
      { name: "Permissions", value: clip(diffBits(0n, role.permissions.bitfield).added.join(", ") || "*aucune*") },
    ],
    ids: { Rôle: role.id },
  });
}

async function onRoleDelete(kami: Kami, state: LogsState, role: Role): Promise<void> {
  const executor = await findExecutor(kami, state, role.guild.id, [AuditLogEvent.RoleDelete], role.id);
  await simple(kami, {
    guild: role.guild,
    category: "roles",
    event: "role_delete",
    title: "🗑️ Rôle supprimé",
    summary: `Rôle supprimé : @${role.name}`,
    description: `\`@${role.name}\``,
    executor,
    targetId: role.id,
    color: 0xef4444,
    fields: [
      { name: "Couleur", value: role.hexColor, inline: true },
      { name: "Membres", value: String(role.members.size), inline: true },
      { name: "Permissions", value: clip(diffBits(0n, role.permissions.bitfield).added.join(", ") || "*aucune*") },
    ],
    ids: { Rôle: role.id },
  });
}

async function onRoleUpdate(kami: Kami, state: LogsState, before: Role, after: Role): Promise<void> {
  const changes = diffFields([
    { label: "Nom", before: before.name, after: after.name },
    { label: "Couleur", before: before.hexColor, after: after.hexColor },
    { label: "Affiché séparément", before: before.hoist, after: after.hoist },
    { label: "Mentionnable", before: before.mentionable, after: after.mentionable },
    { label: "Icône", before: before.icon ?? before.unicodeEmoji, after: after.icon ?? after.unicodeEmoji },
  ]);
  const perms = diffBits(before.permissions.bitfield, after.permissions.bitfield);
  if (!changes.length && !perms.added.length && !perms.removed.length) return;
  const executor = await findExecutor(kami, state, after.guild.id, [AuditLogEvent.RoleUpdate], after.id);
  const fields = changeLines(changes);
  if (perms.added.length) fields.push({ name: "✅ Permissions ajoutées", value: clip(perms.added.join(", ")) });
  if (perms.removed.length) fields.push({ name: "⛔ Permissions retirées", value: clip(perms.removed.join(", ")) });
  await simple(kami, {
    guild: after.guild,
    category: "roles",
    event: "role_update",
    title: "✏️ Rôle modifié",
    summary: `Rôle modifié : @${after.name}`,
    description: `<@&${after.id}>`,
    executor,
    targetId: after.id,
    fields,
    data: { changes, permissionsAdded: perms.added, permissionsRemoved: perms.removed },
    ids: { Rôle: after.id },
  });
}

async function onGuildUpdate(kami: Kami, state: LogsState, before: Guild, after: Guild): Promise<void> {
  const ch = (id: string | null) => (id ? `#${after.channels.cache.get(id)?.name ?? id}` : null);
  const changes = diffFields([
    { label: "Nom", before: before.name, after: after.name },
    { label: "Icône", before: before.icon, after: after.icon },
    { label: "Bannière", before: before.banner, after: after.banner },
    { label: "Fond d'invitation", before: before.splash, after: after.splash },
    { label: "Description", before: before.description, after: after.description },
    { label: "URL personnalisée", before: before.vanityURLCode, after: after.vanityURLCode },
    { label: "Niveau de vérification", before: before.verificationLevel, after: after.verificationLevel },
    { label: "Filtre de contenu", before: before.explicitContentFilter, after: after.explicitContentFilter },
    { label: "Notifications par défaut", before: before.defaultMessageNotifications, after: after.defaultMessageNotifications },
    { label: "Salon AFK", before: ch(before.afkChannelId), after: ch(after.afkChannelId) },
    { label: "Délai AFK", before: before.afkTimeout, after: after.afkTimeout },
    { label: "Salon système", before: ch(before.systemChannelId), after: ch(after.systemChannelId) },
    { label: "Salon des règles", before: ch(before.rulesChannelId), after: ch(after.rulesChannelId) },
    { label: "Salon des mises à jour", before: ch(before.publicUpdatesChannelId), after: ch(after.publicUpdatesChannelId) },
    { label: "Propriétaire", before: before.ownerId ? `<@${before.ownerId}>` : null, after: after.ownerId ? `<@${after.ownerId}>` : null },
    { label: "A2F modération", before: before.mfaLevel, after: after.mfaLevel },
    { label: "Langue", before: before.preferredLocale, after: after.preferredLocale },
    { label: "Barre de progression des boosts", before: before.premiumProgressBarEnabled, after: after.premiumProgressBarEnabled },
  ]);
  if (before.premiumTier !== after.premiumTier) {
    await simple(kami, {
      guild: after,
      category: "boosts",
      event: "boost_tier",
      title: after.premiumTier > before.premiumTier ? "🚀 Niveau de boost atteint" : "📉 Niveau de boost perdu",
      summary: `Niveau de boost : ${before.premiumTier} → ${after.premiumTier} (${after.premiumSubscriptionCount ?? 0} boosts)`,
      fields: [
        { name: "Niveau", value: `${before.premiumTier} → ${after.premiumTier}`, inline: true },
        { name: "Boosts", value: String(after.premiumSubscriptionCount ?? 0), inline: true },
      ],
    });
  }
  if (!changes.length) return;
  const executor = await findExecutor(kami, state, after.id, [AuditLogEvent.GuildUpdate]);
  await simple(kami, {
    guild: after,
    category: "server",
    event: "guild_update",
    title: "🏠 Serveur modifié",
    summary: `Serveur modifié (${changes.map((c) => c.label).join(", ")})`,
    executor,
    fields: changeLines(changes),
    thumbnail: after.iconURL({ size: 128 }),
    data: { changes },
  });
}

async function onEmoji(kami: Kami, state: LogsState, kind: "create" | "delete" | "update", emoji: GuildEmoji, before?: GuildEmoji): Promise<void> {
  const type = kind === "create" ? AuditLogEvent.EmojiCreate : kind === "delete" ? AuditLogEvent.EmojiDelete : AuditLogEvent.EmojiUpdate;
  if (kind === "update" && before?.name === emoji.name) return;
  const executor = await findExecutor(kami, state, emoji.guild.id, [type], emoji.id);
  const titles = { create: "😀 Emoji ajouté", delete: "🗑️ Emoji supprimé", update: "✏️ Emoji renommé" };
  await simple(kami, {
    guild: emoji.guild,
    category: "server",
    event: `emoji_${kind}`,
    title: titles[kind],
    summary: kind === "update" ? `Emoji renommé : :${before?.name}: → :${emoji.name}:` : `${titles[kind].slice(3)} : :${emoji.name}:`,
    description: kind === "delete" ? `\`:${emoji.name}:\`` : `${emoji} \`:${emoji.name}:\``,
    executor,
    targetId: emoji.id,
    thumbnail: emoji.imageURL({ size: 128 }),
    color: kind === "delete" ? 0xef4444 : undefined,
    ids: { Emoji: emoji.id },
  });
}

async function onSticker(kami: Kami, state: LogsState, kind: "create" | "delete" | "update", sticker: Sticker, before?: Sticker): Promise<void> {
  if (!sticker.guild) return;
  const type = kind === "create" ? AuditLogEvent.StickerCreate : kind === "delete" ? AuditLogEvent.StickerDelete : AuditLogEvent.StickerUpdate;
  const changes = before ? diffFields([{ label: "Nom", before: before.name, after: sticker.name }, { label: "Description", before: before.description, after: sticker.description }, { label: "Emoji associé", before: before.tags, after: sticker.tags }]) : [];
  if (kind === "update" && !changes.length) return;
  const executor = await findExecutor(kami, state, sticker.guild.id, [type], sticker.id);
  const titles = { create: "🏷️ Autocollant ajouté", delete: "🗑️ Autocollant supprimé", update: "✏️ Autocollant modifié" };
  await simple(kami, {
    guild: sticker.guild,
    category: "server",
    event: `sticker_${kind}`,
    title: titles[kind],
    summary: `${titles[kind].slice(3)} : ${sticker.name}`,
    executor,
    targetId: sticker.id,
    thumbnail: sticker.url,
    fields: changeLines(changes),
    ids: { Autocollant: sticker.id },
  });
}

function threadKind(thread: AnyThreadChannel): string {
  return thread.parent?.type === ChannelType.GuildForum || thread.parent?.type === ChannelType.GuildMedia ? "post de forum" : "fil";
}

function threadTags(thread: AnyThreadChannel, ids: string[]): string {
  const parent = thread.parent;
  if (!(parent instanceof ForumChannel)) return ids.join(", ");
  return ids.map((id) => parent.availableTags.find((t) => t.id === id)?.name ?? id).join(", ");
}

async function onThreadCreate(kami: Kami, thread: AnyThreadChannel, newlyCreated: boolean): Promise<void> {
  if (!newlyCreated) return;
  const owner = thread.ownerId ? await kami.client.users.fetch(thread.ownerId).catch(() => null) : null;
  const kind = threadKind(thread);
  await simple(kami, {
    guild: thread.guild,
    category: "server",
    event: "thread_create",
    title: kind === "fil" ? "🧵 Fil créé" : "📝 Nouveau post de forum",
    summary: `${kind === "fil" ? "Fil créé" : "Post de forum créé"} : ${thread.name} dans <#${thread.parentId}>${owner ? ` par ${owner.tag}` : ""}`,
    description: `<#${thread.id}> dans <#${thread.parentId}>`,
    targetId: thread.id,
    channelId: thread.id,
    parentId: thread.parentId,
    fields: [
      { name: "Auteur", value: who(owner, thread.ownerId), inline: true },
      ...(thread.appliedTags.length ? [{ name: "Tags", value: threadTags(thread, thread.appliedTags), inline: true }] : []),
    ],
    ids: { Fil: thread.id, Parent: thread.parentId },
  });
}

async function onThreadDelete(kami: Kami, state: LogsState, thread: AnyThreadChannel): Promise<void> {
  const executor = await findExecutor(kami, state, thread.guild.id, [AuditLogEvent.ThreadDelete], thread.id);
  await simple(kami, {
    guild: thread.guild,
    category: "server",
    event: "thread_delete",
    title: `🗑️ ${threadKind(thread) === "fil" ? "Fil" : "Post de forum"} supprimé`,
    summary: `${threadKind(thread)} supprimé : ${thread.name} (<#${thread.parentId}>)`,
    executor,
    targetId: thread.id,
    channelId: thread.id,
    parentId: thread.parentId,
    color: 0xef4444,
    ids: { Fil: thread.id, Parent: thread.parentId },
  });
}

async function onThreadUpdate(kami: Kami, state: LogsState, before: AnyThreadChannel, after: AnyThreadChannel): Promise<void> {
  const changes = diffFields([
    { label: "Nom", before: before.name, after: after.name },
    { label: "Archivé", before: before.archived, after: after.archived },
    { label: "Verrouillé", before: before.locked, after: after.locked },
    { label: "Tags", before: threadTags(before, before.appliedTags), after: threadTags(after, after.appliedTags) },
    { label: "Épinglé", before: before.flags.has("Pinned"), after: after.flags.has("Pinned") },
  ]);
  if (!changes.length) return;
  const onlyAutoArchive = changes.length === 1 && changes[0]!.label === "Archivé" && after.archived;
  const executor = onlyAutoArchive ? null : await findExecutor(kami, state, after.guild.id, [AuditLogEvent.ThreadUpdate], after.id);
  await simple(kami, {
    guild: after.guild,
    category: "server",
    event: "thread_update",
    title: `✏️ ${threadKind(after) === "fil" ? "Fil" : "Post de forum"} modifié`,
    summary: `${threadKind(after)} modifié : ${after.name} (${changes.map((c) => c.label).join(", ")})`,
    description: `<#${after.id}> dans <#${after.parentId}>`,
    executor,
    targetId: after.id,
    channelId: after.id,
    parentId: after.parentId,
    fields: changeLines(changes),
    data: { changes },
    ids: { Fil: after.id, Parent: after.parentId },
  });
}

const EVENT_STATUS = ["", "Programmé", "En cours", "Terminé", "Annulé"];

async function onScheduledEvent(kami: Kami, state: LogsState, kind: "create" | "update" | "delete", event: GuildScheduledEvent | PartialGuildScheduledEvent, before?: GuildScheduledEvent | PartialGuildScheduledEvent | null): Promise<void> {
  const guild = event.guild;
  if (!guild || event.partial) return;
  const type = kind === "create" ? AuditLogEvent.GuildScheduledEventCreate : kind === "delete" ? AuditLogEvent.GuildScheduledEventDelete : AuditLogEvent.GuildScheduledEventUpdate;
  const changes =
    kind === "update" && before && !before.partial
      ? diffFields([
          { label: "Nom", before: before.name, after: event.name },
          { label: "Description", before: before.description, after: event.description },
          { label: "Début", before: before.scheduledStartTimestamp ? ts(before.scheduledStartTimestamp) : null, after: event.scheduledStartTimestamp ? ts(event.scheduledStartTimestamp) : null },
          { label: "Statut", before: EVENT_STATUS[before.status], after: EVENT_STATUS[event.status] },
        ])
      : [];
  if (kind === "update" && !changes.length) return;
  const executor = kind === "update" && changes.every((c) => c.label === "Statut") ? null : await findExecutor(kami, state, guild.id, [type], event.id);
  const titles = { create: "📅 Événement créé", update: "📅 Événement modifié", delete: "📅 Événement supprimé" };
  await simple(kami, {
    guild,
    category: "server",
    event: `scheduled_event_${kind}`,
    title: titles[kind],
    summary: `${titles[kind].slice(3)} : ${event.name}`,
    description: event.url,
    executor,
    targetId: event.id,
    fields: kind === "update" ? changeLines(changes) : [{ name: "Début", value: event.scheduledStartTimestamp ? ts(event.scheduledStartTimestamp) : "*inconnu*", inline: true }],
    ids: { Événement: event.id },
  });
}

async function onAutomodRule(kami: Kami, state: LogsState, kind: "create" | "update" | "delete", rule: AutoModerationRule, before?: AutoModerationRule | null): Promise<void> {
  const type = kind === "create" ? AuditLogEvent.AutoModerationRuleCreate : kind === "delete" ? AuditLogEvent.AutoModerationRuleDelete : AuditLogEvent.AutoModerationRuleUpdate;
  const changes = before
    ? diffFields([
        { label: "Nom", before: before.name, after: rule.name },
        { label: "Activée", before: before.enabled, after: rule.enabled },
        { label: "Mots-clés", before: before.triggerMetadata.keywordFilter.join(", "), after: rule.triggerMetadata.keywordFilter.join(", ") },
        { label: "Salons exemptés", before: before.exemptChannels.size, after: rule.exemptChannels.size },
        { label: "Rôles exemptés", before: before.exemptRoles.size, after: rule.exemptRoles.size },
      ])
    : [];
  const executor = await findExecutor(kami, state, rule.guild.id, [type], rule.id);
  const titles = { create: "🤖 Règle AutoMod créée", update: "🤖 Règle AutoMod modifiée", delete: "🤖 Règle AutoMod supprimée" };
  await simple(kami, {
    guild: rule.guild,
    category: "server",
    event: `automod_rule_${kind}`,
    title: titles[kind],
    summary: `${titles[kind].slice(3)} : ${rule.name}`,
    executor,
    targetId: rule.id,
    fields: changeLines(changes),
    ids: { Règle: rule.id },
  });
}

const automodSeen = new Map<string, { at: number; actions: Set<AutoModerationActionType> }>();

async function onAutomodAction(kami: Kami, execution: AutoModerationActionExecution): Promise<void> {
  const key = `${execution.guild.id}:${execution.userId}:${execution.ruleId}:${execution.content}`;
  const now = Date.now();
  for (const [k, v] of automodSeen) if (now - v.at > 5000) automodSeen.delete(k);
  const seen = automodSeen.get(key);
  if (seen) {
    seen.actions.add(execution.action.type);
    return;
  }
  automodSeen.set(key, { at: now, actions: new Set([execution.action.type]) });
  await new Promise((r) => setTimeout(r, 1500));
  const actions = automodSeen.get(key)?.actions ?? new Set([execution.action.type]);
  const labels: Record<number, string> = {
    [AutoModerationActionType.BlockMessage]: "message bloqué",
    [AutoModerationActionType.SendAlertMessage]: "alerte envoyée",
    [AutoModerationActionType.Timeout]: "exclusion temporaire",
    [AutoModerationActionType.BlockMemberInteraction]: "interaction bloquée",
  };
  const user = execution.user ?? (await kami.client.users.fetch(execution.userId).catch(() => null));
  await emit(
    kami,
    {
      guildId: execution.guild.id,
      category: "moderation",
      event: "automod_action",
      summary: `AutoMod (${execution.autoModerationRule?.name ?? execution.ruleId}) : ${[...actions].map((a) => labels[a] ?? a).join(", ")} pour ${user?.tag ?? execution.userId}`,
      targetId: execution.userId,
      channelId: execution.channelId,
      data: { ruleId: execution.ruleId, content: execution.content, matchedKeyword: execution.matchedKeyword, actions: [...actions] },
      embed: logEmbed("moderation", {
        title: "🤖 Action AutoMod",
        author: user,
        color: 0xf59e0b,
        fields: [
          { name: "Membre", value: who(user, execution.userId), inline: true },
          { name: "Règle", value: execution.autoModerationRule?.name ?? execution.ruleId, inline: true },
          { name: "Actions", value: [...actions].map((a) => labels[a] ?? String(a)).join(", "), inline: true },
          ...(execution.channelId ? [{ name: "Salon", value: `<#${execution.channelId}>`, inline: true }] : []),
          ...(execution.matchedKeyword ? [{ name: "Mot détecté", value: `\`${execution.matchedKeyword}\``, inline: true }] : []),
          { name: "Contenu", value: clip(execution.content || "*vide*") },
        ],
        ids: { Membre: execution.userId, Règle: execution.ruleId },
      }),
    },
    { channelId: execution.channelId },
  );
}

async function onInviteCreate(kami: Kami, invite: Invite): Promise<void> {
  if (!invite.guild || !("members" in invite.guild)) return;
  const guild = invite.guild as Guild;
  await simple(kami, {
    guild,
    category: "invites",
    event: "invite_create",
    title: "🔗 Invitation créée",
    summary: `Invitation ${invite.code} créée${invite.inviter ? ` par ${invite.inviter.tag}` : ""} pour <#${invite.channelId}>`,
    description: `\`${invite.url}\``,
    targetId: invite.code,
    channelId: invite.channelId,
    fields: [
      { name: "Créée par", value: who(invite.inviter ?? null, invite.inviterId), inline: true },
      { name: "Salon", value: invite.channelId ? `<#${invite.channelId}>` : "*inconnu*", inline: true },
      { name: "Expiration", value: invite.maxAge ? `${formatDuration(invite.maxAge * 1000)} (${invite.expiresTimestamp ? ts(invite.expiresTimestamp, "R") : "?"})` : "Jamais", inline: true },
      { name: "Utilisations max", value: invite.maxUses ? String(invite.maxUses) : "Illimitées", inline: true },
      { name: "Temporaire", value: formatValue(invite.temporary), inline: true },
    ],
    data: { code: invite.code, inviterId: invite.inviterId, maxAge: invite.maxAge, maxUses: invite.maxUses, temporary: invite.temporary },
    ids: { Code: invite.code, Créateur: invite.inviterId },
  });
}

async function onInviteDelete(kami: Kami, state: LogsState, invite: Invite): Promise<void> {
  if (!invite.guild || !("members" in invite.guild)) return;
  const guild = invite.guild as Guild;
  const entry = await state.audit.wait(guild.id, [AuditLogEvent.InviteDelete], (e) => e.changes.some((c) => c.key === "code" && c.old === invite.code), 2500);
  const executor = await executorOf(kami, entry);
  await simple(kami, {
    guild,
    category: "invites",
    event: "invite_delete",
    title: "🔗 Invitation supprimée",
    summary: `Invitation ${invite.code} supprimée ou expirée`,
    description: `\`${invite.code}\`${executor ? "" : " (expirée ou supprimée)"}`,
    executor,
    targetId: invite.code,
    channelId: invite.channelId,
    color: 0x64748b,
    ids: { Code: invite.code },
  });
}

function change(entry: GuildAuditLogsEntry, key: string): { old: unknown; new: unknown } | null {
  const c = entry.changes.find((x) => x.key === key);
  return c ? { old: c.old, new: c.new } : null;
}

async function onAuditEntry(kami: Kami, state: LogsState, entry: GuildAuditLogsEntry, guild: Guild): Promise<void> {
  state.audit.push(guild, entry);
  if (isSelf(kami, entry.executorId)) return;
  const executor = await executorOf(kami, entry);
  const target = entry.targetId ? await kami.client.users.fetch(entry.targetId).catch(() => null) : null;
  const reason = entry.reason ?? "*aucune raison*";
  const mod = (event: string, title: string, verb: string, extraFields: { name: string; value: string; inline?: boolean }[] = [], color = 0xef4444) =>
    simple(kami, {
      guild,
      category: "moderation",
      event,
      title,
      summary: `${target?.tag ?? entry.targetId ?? "?"} ${verb} — ${entry.reason ?? "sans raison"}`,
      executor,
      targetId: entry.targetId,
      color,
      thumbnail: target?.displayAvatarURL({ size: 128 }),
      fields: [{ name: "Membre", value: who(target, entry.targetId), inline: true }, ...extraFields, { name: "Raison", value: clip(reason) }],
      data: { reason: entry.reason, source: "manual" },
      ids: { Membre: entry.targetId },
    });

  switch (entry.action) {
    case AuditLogEvent.MemberBanAdd:
      return mod("ban", "🔨 Membre banni", "a été banni");
    case AuditLogEvent.MemberBanRemove:
      return mod("unban", "🔓 Membre débanni", "a été débanni", [], 0x22c55e);
    case AuditLogEvent.MemberKick:
      return mod("kick", "👢 Membre expulsé", "a été expulsé", [], 0xf97316);
    case AuditLogEvent.MemberPrune: {
      const extra = (entry.extra ?? {}) as { removed?: number; days?: number };
      return simple(kami, {
        guild,
        category: "moderation",
        event: "prune",
        title: "🧹 Membres inactifs expulsés",
        summary: `${extra.removed ?? "?"} membres inactifs (${extra.days ?? "?"} jours) expulsés`,
        executor,
        color: 0xf97316,
        fields: [
          { name: "Membres expulsés", value: String(extra.removed ?? "?"), inline: true },
          { name: "Inactivité", value: `${extra.days ?? "?"} jours`, inline: true },
          { name: "Raison", value: clip(reason) },
        ],
      });
    }
    case AuditLogEvent.MemberUpdate: {
      const timeout = change(entry, "communication_disabled_until");
      if (!timeout) return;
      if (timeout.new) {
        const until = Date.parse(String(timeout.new));
        return mod("timeout", "⏳ Exclusion temporaire", "a été exclu temporairement", [
          { name: "Jusqu'au", value: `${ts(until)} (${ts(until, "R")})`, inline: true },
          { name: "Durée", value: formatDuration(Math.max(0, until - Date.now())), inline: true },
        ], 0xf59e0b);
      }
      return mod("untimeout", "✅ Exclusion levée", "n'est plus exclu temporairement", [], 0x22c55e);
    }
    case AuditLogEvent.WebhookCreate:
    case AuditLogEvent.WebhookUpdate:
    case AuditLogEvent.WebhookDelete: {
      const kind = entry.action === AuditLogEvent.WebhookCreate ? "create" : entry.action === AuditLogEvent.WebhookDelete ? "delete" : "update";
      const name = change(entry, "name");
      const channel = change(entry, "channel_id");
      const titles = { create: "🪝 Webhook créé", update: "🪝 Webhook modifié", delete: "🪝 Webhook supprimé" };
      const webhookName = String((kind === "delete" ? name?.old : name?.new) ?? (entry.target as { name?: string } | null)?.name ?? entry.targetId);
      const channelId = String((kind === "delete" ? channel?.old : channel?.new) ?? "") || null;
      return simple(kami, {
        guild,
        category: "server",
        event: `webhook_${kind}`,
        title: titles[kind],
        summary: `${titles[kind].slice(3)} : ${webhookName}${channelId ? ` (<#${channelId}>)` : ""}`,
        executor,
        targetId: entry.targetId,
        channelId,
        color: kind === "delete" ? 0xef4444 : 0xf59e0b,
        fields: [
          { name: "Nom", value: kind === "update" && name ? `${formatValue(name.old)} → ${formatValue(name.new)}` : webhookName, inline: true },
          ...(channelId ? [{ name: "Salon", value: kind === "update" && channel ? `<#${channel.old}> → <#${channel.new}>` : `<#${channelId}>`, inline: true }] : []),
        ],
        ids: { Webhook: entry.targetId },
      });
    }
    case AuditLogEvent.BotAdd:
      return simple(kami, {
        guild,
        category: "server",
        event: "bot_add",
        title: "🤖 Bot ajouté au serveur",
        summary: `Bot ajouté : ${target?.tag ?? entry.targetId}`,
        executor,
        targetId: entry.targetId,
        color: 0xf59e0b,
        fields: [{ name: "Bot", value: who(target, entry.targetId), inline: true }],
        ids: { Bot: entry.targetId },
      });
    case AuditLogEvent.IntegrationCreate:
    case AuditLogEvent.IntegrationUpdate:
    case AuditLogEvent.IntegrationDelete: {
      const kind = entry.action === AuditLogEvent.IntegrationCreate ? "create" : entry.action === AuditLogEvent.IntegrationDelete ? "delete" : "update";
      const integration = entry.target as { name?: string; type?: string } | null;
      const titles = { create: "🔌 Intégration ajoutée", update: "🔌 Intégration modifiée", delete: "🔌 Intégration retirée" };
      return simple(kami, {
        guild,
        category: "server",
        event: `integration_${kind}`,
        title: titles[kind],
        summary: `${titles[kind].slice(3)} : ${integration?.name ?? entry.targetId}`,
        executor,
        targetId: entry.targetId,
        fields: [
          { name: "Nom", value: integration?.name ?? "*inconnu*", inline: true },
          { name: "Type", value: integration?.type ?? "*inconnu*", inline: true },
        ],
        ids: { Intégration: entry.targetId },
      });
    }
    default:
      return;
  }
}

export function setupServerLogs(kami: Kami, state: LogsState): void {
  const c = kami.client;
  const run = (what: string, p: Promise<unknown>) => void p.catch((err) => kami.log.warn({ err }, `Log ${what} impossible`));
  c.on(Events.GuildAuditLogEntryCreate, (entry, guild) => run("d'audit", onAuditEntry(kami, state, entry, guild)));
  c.on(Events.ChannelCreate, (ch) => run("de salon", onChannelCreate(kami, state, ch)));
  c.on(Events.ChannelDelete, (ch) => run("de salon", onChannelDelete(kami, state, ch)));
  c.on(Events.ChannelUpdate, (b, a) => run("de salon", onChannelUpdate(kami, state, b, a)));
  c.on(Events.GuildRoleCreate, (r) => run("de rôle", onRoleCreate(kami, state, r)));
  c.on(Events.GuildRoleDelete, (r) => run("de rôle", onRoleDelete(kami, state, r)));
  c.on(Events.GuildRoleUpdate, (b, a) => run("de rôle", onRoleUpdate(kami, state, b, a)));
  c.on(Events.GuildUpdate, (b, a) => run("de serveur", onGuildUpdate(kami, state, b, a)));
  c.on(Events.GuildEmojiCreate, (e) => run("d'emoji", onEmoji(kami, state, "create", e)));
  c.on(Events.GuildEmojiDelete, (e) => run("d'emoji", onEmoji(kami, state, "delete", e)));
  c.on(Events.GuildEmojiUpdate, (b, a) => run("d'emoji", onEmoji(kami, state, "update", a, b)));
  c.on(Events.GuildStickerCreate, (s) => run("d'autocollant", onSticker(kami, state, "create", s)));
  c.on(Events.GuildStickerDelete, (s) => run("d'autocollant", onSticker(kami, state, "delete", s)));
  c.on(Events.GuildStickerUpdate, (b, a) => run("d'autocollant", onSticker(kami, state, "update", a, b)));
  c.on(Events.ThreadCreate, (t, n) => run("de fil", onThreadCreate(kami, t, n)));
  c.on(Events.ThreadDelete, (t) => run("de fil", onThreadDelete(kami, state, t)));
  c.on(Events.ThreadUpdate, (b, a) => run("de fil", onThreadUpdate(kami, state, b, a)));
  c.on(Events.GuildScheduledEventCreate, (e) => run("d'événement", onScheduledEvent(kami, state, "create", e)));
  c.on(Events.GuildScheduledEventUpdate, (b, a) => run("d'événement", onScheduledEvent(kami, state, "update", a, b)));
  c.on(Events.GuildScheduledEventDelete, (e) => run("d'événement", onScheduledEvent(kami, state, "delete", e)));
  c.on(Events.AutoModerationRuleCreate, (r) => run("AutoMod", onAutomodRule(kami, state, "create", r)));
  c.on(Events.AutoModerationRuleUpdate, (b, a) => run("AutoMod", onAutomodRule(kami, state, "update", a, b)));
  c.on(Events.AutoModerationRuleDelete, (r) => run("AutoMod", onAutomodRule(kami, state, "delete", r)));
  c.on(Events.AutoModerationActionExecution, (e) => run("AutoMod", onAutomodAction(kami, e)));
  c.on(Events.InviteCreate, (i) => run("d'invitation", onInviteCreate(kami, i)));
  c.on(Events.InviteDelete, (i) => run("d'invitation", onInviteDelete(kami, state, i)));
}
