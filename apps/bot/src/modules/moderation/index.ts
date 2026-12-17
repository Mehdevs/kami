import { PermLevel } from "@kami/core";
import { type ButtonInteraction, Events, MessageFlags } from "discord.js";
import type { Kami } from "../../framework/kami";
import type { ComponentInteraction, KamiModule } from "../../framework/types";
import { channelCommands, renewAll, renewAllConfirm, renewOne } from "./channels";
import { sanctionCommands, sanctionsPage } from "./commands";
import { memberCommands } from "./members";
import * as svc from "./service";

export * as moderation from "./service";

async function onComponent(i: ComponentInteraction, args: string[], kami: Kami): Promise<void> {
  if (!i.isButton() || !i.inCachedGuild()) return;
  const button = i as ButtonInteraction<"cached">;
  const [kind, ...rest] = args;
  const invoker = kind === "sanc" ? rest[2] : kind === "renew" ? rest[1] : rest[0];
  if (invoker && invoker !== button.user.id) {
    await button.reply({ embeds: [kami.embeds.error(button.guildId, "Ce bouton ne t'est pas destiné.")], flags: MessageFlags.Ephemeral });
    return;
  }
  switch (kind) {
    case "sanc":
      await button.update(sanctionsPage(kami, button.guildId, rest[0]!, Number(rest[1]), button.user.id));
      return;
    case "cancel":
      await button.update({ embeds: [kami.embeds.info(button.guildId, "Action annulée.")], components: [] });
      return;
    case "renew": {
      if (kami.perms.levelOf(button.member) < PermLevel.Admin) return;
      const channel = button.guild.channels.cache.get(rest[0]!);
      if (!channel) {
        await button.update({ embeds: [kami.embeds.error(button.guildId, "Salon introuvable.")], components: [] });
        return;
      }
      const sameChannel = channel.id === button.channelId;
      if (!sameChannel) await button.update({ embeds: [kami.embeds.info(button.guildId, "⏳ Recréation en cours…")], components: [] });
      else await button.deferUpdate();
      const clone = await renewOne(kami, channel, button.user.tag);
      await kami.logger.log({ guildId: button.guildId, category: "moderation", event: "renew", summary: `${button.user.tag} a recréé #${channel.name}`, actorId: button.user.id, channelId: clone?.id ?? null });
      if (clone?.isTextBased() && "send" in clone) await clone.send({ embeds: [kami.embeds.success(button.guildId, `Salon recréé par ${button.user}.`)] }).catch(() => {});
      if (!sameChannel) await button.editReply({ embeds: [kami.embeds.success(button.guildId, clone ? `Salon recréé : <#${clone.id}>.` : "Impossible de recréer ce salon.")] }).catch(() => {});
      return;
    }
    case "renewall": {
      if (kami.perms.levelOf(button.member) < PermLevel.BotOwner) return;
      if (rest[1] === "1") {
        await button.update({ embeds: [kami.embeds.warn(button.guildId, "Dernière confirmation : **tous** les salons vont être recréés.")], components: [renewAllConfirm(button.user.id, 2)] });
        return;
      }
      await button.update({ embeds: [kami.embeds.info(button.guildId, "⏳ Recréation de tous les salons…")], components: [] });
      const n = await renewAll(kami, [...button.guild.channels.cache.values()], button.user.tag);
      await kami.logger.log({ guildId: button.guildId, category: "moderation", event: "renew_all", summary: `${button.user.tag} a recréé ${n} salon(s) (renew all)`, actorId: button.user.id });
      return;
    }
  }
}

export const moderationModule: KamiModule = {
  name: "moderation",
  commands: [...sanctionCommands(), ...channelCommands(), ...memberCommands()],
  setup(kami) {
    kami.components.register("mod", (i, args) => onComponent(i, args, kami));

    kami.client.on(Events.GuildMemberAdd, (member) => void svc.reapplyMuteRole(kami, member).catch((err) => kami.log.warn({ err }, "Réapplication du mute impossible")));

    const run = async (fn: () => Promise<svc.ActResult | string>) => {
      try {
        return await fn();
      } catch (err) {
        if (err instanceof svc.ModerationError) throw new Error(err.message);
        throw err;
      }
    };

    kami.actions.register("mod.ban", ({ guild, input, actorId }) =>
      run(() => svc.ban(kami, { guild, targetId: input.userId, moderatorId: actorId, reason: input.reason, durationMs: input.durationMs, deleteMessageSeconds: input.deleteMessageSeconds, source: "dashboard" })),
    );
    kami.actions.register("mod.unban", ({ guild, input, actorId }) => run(() => svc.unban(kami, { guild, targetId: input.userId, moderatorId: actorId, reason: input.reason, source: "dashboard" })));
    kami.actions.register("mod.kick", ({ guild, input, actorId }) => run(() => svc.kick(kami, { guild, targetId: input.userId, moderatorId: actorId, reason: input.reason, source: "dashboard" })));
    kami.actions.register("mod.timeout", ({ guild, input, actorId }) =>
      run(() => svc.timeout(kami, { guild, targetId: input.userId, moderatorId: actorId, reason: input.reason, durationMs: input.durationMs, source: "dashboard" })),
    );
    kami.actions.register("mod.untimeout", ({ guild, input, actorId }) => run(() => svc.unmute(kami, { guild, targetId: input.userId, moderatorId: actorId, reason: input.reason, source: "dashboard" })));
    kami.actions.register("mod.warn", ({ guild, input, actorId }) => run(() => svc.warn(kami, { guild, targetId: input.userId, moderatorId: actorId, reason: input.reason, source: "dashboard" })));
    kami.actions.register("mod.derank", ({ guild, input, actorId }) => run(() => svc.derank(kami, { guild, targetId: input.userId, moderatorId: actorId, reason: input.reason, source: "dashboard" })));
    kami.actions.register("mod.revokeSanction", ({ guild, input, actorId }) => run(() => svc.revokeSanction(kami, guild, input.sanctionId, actorId)));

    kami.scheduler.every("mod-expiry", 30_000, () => svc.processExpirations(kami), { runOnStart: true });
  },
};
