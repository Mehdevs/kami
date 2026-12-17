import { type ButtonInteraction, Events } from "discord.js";
import type { Kami } from "../../framework/kami";
import type { KamiModule } from "../../framework/types";
import { counterCommand, refreshAllCounters, refreshCounters } from "./counters";
import { createGiveaway, endDueGiveaways, endGiveaway, giveawayCommand, onGiveawayButton, rerollGiveaway } from "./giveaway";
import { handleInviteJoin, handleInviteLeave, inviteCommand, invitesCommand, InviteTracker, rewardCommand } from "./invites";
import { levelsCommand, onLevelMessage, rankCommand, topCommand, voiceXpTick, xpCommand } from "./levels";
import { autoreactCommand, onAutoreact, onSoutienPresence, onStickyMessage, soutienCommand, soutienSweep, stickyCommand } from "./misc";
import { onRolemenuComponent, onRolemenuReaction, publishRolemenu, rolemenuCommand } from "./rolemenu";
import { cleanupTempvocs, onTempvocComponent, onTempvocVoiceUpdate, tempvocCommand } from "./tempvoc";
import { applyAutoroles, leaveCommand, sendLeave, sendWelcome, welcomeCommand } from "./welcome";

function guarded<A extends unknown[]>(kami: Kami, name: string, fn: (...args: A) => Promise<unknown> | unknown) {
  return (...args: A) => {
    Promise.resolve()
      .then(() => fn(...args))
      .catch((err) => kami.log.error({ err, handler: name }, "Erreur du module communauté"));
  };
}

export const communityModule: KamiModule = {
  name: "community",
  commands: [
    welcomeCommand(),
    leaveCommand(),
    inviteCommand(),
    invitesCommand(),
    rewardCommand(),
    rankCommand(),
    topCommand(),
    levelsCommand(),
    xpCommand(),
    giveawayCommand(),
    rolemenuCommand(),
    tempvocCommand(),
    counterCommand(),
    soutienCommand(),
    autoreactCommand(),
    stickyCommand(),
  ],
  setup(kami) {
    const tracker = new InviteTracker(kami);
    const { client } = kami;

    client.on(
      Events.GuildMemberAdd,
      guarded(kami, "memberAdd", async (member) => {
        if (kami.perms.isBlacklisted(member.id)) return;
        const inviter = await handleInviteJoin(kami, tracker, member).catch((err) => {
          kami.log.warn({ err, guildId: member.guild.id }, "Suivi d'invitation impossible");
          return null;
        });
        await sendWelcome(kami, member, inviter);
        await applyAutoroles(kami, member);
      }),
    );

    client.on(
      Events.GuildMemberRemove,
      guarded(kami, "memberRemove", async (member) => {
        const inviter = await handleInviteLeave(kami, member).catch(() => null);
        await sendLeave(kami, member, inviter);
      }),
    );

    client.on(Events.InviteCreate, guarded(kami, "inviteCreate", (invite) => tracker.onCreate(invite)));
    client.on(Events.InviteDelete, guarded(kami, "inviteDelete", (invite) => tracker.onDelete(invite)));
    client.on(Events.GuildCreate, guarded(kami, "guildCreate", (guild) => tracker.sync(guild)));

    client.on(
      Events.MessageCreate,
      guarded(kami, "messageCreate", async (message) => {
        if (!message.inGuild()) return;
        onStickyMessage(kami, message);
        await onAutoreact(kami, message);
        await onLevelMessage(kami, message);
      }),
    );

    client.on(Events.VoiceStateUpdate, guarded(kami, "voiceState", (oldState, newState) => onTempvocVoiceUpdate(kami, oldState, newState)));
    client.on(Events.PresenceUpdate, guarded(kami, "presence", (_old, presence) => onSoutienPresence(kami, presence)));
    client.on(Events.MessageReactionAdd, guarded(kami, "reactionAdd", (reaction, user) => onRolemenuReaction(kami, reaction, user, true)));
    client.on(Events.MessageReactionRemove, guarded(kami, "reactionRemove", (reaction, user) => onRolemenuReaction(kami, reaction, user, false)));

    kami.components.register("gw", (interaction, args) => onGiveawayButton(kami, interaction as ButtonInteraction<"cached">, args));
    kami.components.register("rm", (interaction, args) => {
      if (!interaction.inCachedGuild() || interaction.isModalSubmit()) return Promise.resolve();
      return onRolemenuComponent(kami, interaction, args);
    });
    kami.components.register("tv", (interaction, args) => onTempvocComponent(kami, interaction, args));

    kami.actions.register("giveaway.create", async ({ guild, input, actorId }) => {
      const g = await createGiveaway(kami, guild, {
        channelId: input.channelId,
        prize: input.prize,
        winners: input.winners,
        durationMs: input.durationMs,
        hostId: /^\d+$/.test(actorId) ? actorId : kami.client.user!.id,
        requirements: input.requirements,
      });
      return { giveawayId: g.id, messageId: g.messageId };
    });
    kami.actions.register("giveaway.end", async ({ input }) => ({ winners: await endGiveaway(kami, input.giveawayId) }));
    kami.actions.register("giveaway.reroll", async ({ input }) => ({ winners: await rerollGiveaway(kami, input.giveawayId, input.winners) }));
    kami.actions.register("rolemenu.publish", async ({ guild, input }) => publishRolemenu(kami, guild, input.rolemenuId));
    kami.actions.register("counters.refresh", async ({ guild }) => ({ updated: await refreshCounters(kami, guild) }));

    kami.scheduler.every("community-invites-sync", 30 * 60_000, async () => {
      for (const guild of kami.client.guilds.cache.values()) await tracker.sync(guild);
    }, { runOnStart: true });
    kami.scheduler.every("community-giveaways", 15_000, () => endDueGiveaways(kami), { runOnStart: true });
    kami.scheduler.every("community-voicexp", 60_000, () => voiceXpTick(kami));
    kami.scheduler.every("community-tempvoc-cleanup", 120_000, () => cleanupTempvocs(kami), { runOnStart: true });
    kami.scheduler.every("community-counters", 600_000, () => refreshAllCounters(kami), { runOnStart: true });
    kami.scheduler.every("community-soutien", 15 * 60_000, () => soutienSweep(kami));
  },
};
