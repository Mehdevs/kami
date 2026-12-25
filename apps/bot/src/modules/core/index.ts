import { paths } from "@kami/core";
import { backupDatabase } from "@kami/core/db";
import { EmbedBuilder, Events, type StringSelectMenuInteraction } from "discord.js";
import { readdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import type { KamiModule } from "../../framework/types";
import { applyPresence, botconfigCommand, loadPresence, onDirectMessage, pingCommand, prefixCommand, savePresence, serverCommand, themeCommand } from "./bot";
import { helpCommand, onHelpSelect } from "./help";
import {
  blacklistBanEverywhere,
  blacklistCommand,
  blacklistRankCommand,
  blacklistUnbanEverywhere,
  enforceBlacklistOnJoin,
  ownerCommand,
  permCommand,
  publicCommand,
  whitelistCommand,
} from "./lists";

const KEEP_DB_BACKUPS = 14;

export const coreModule: KamiModule = {
  name: "core",
  commands: [
    helpCommand(),
    pingCommand(),
    ownerCommand(),
    whitelistCommand(),
    blacklistCommand(),
    blacklistRankCommand(),
    permCommand(),
    publicCommand(),
    prefixCommand(),
    themeCommand(),
    botconfigCommand(),
    serverCommand(),
  ],
  setup(kami) {
    kami.components.register("help", (i, args) => onHelpSelect(i as StringSelectMenuInteraction<"cached">, args, kami));

    kami.client.on(Events.ClientReady, (client) => applyPresence(client, loadPresence(kami)));

    kami.client.on(Events.MessageCreate, (message) => void onDirectMessage(kami, message));

    kami.client.on(Events.GuildMemberAdd, (member) => enforceBlacklistOnJoin(kami, member.guild, member.id));

    kami.client.on(Events.GuildBanRemove, async (ban) => {
      if (!kami.perms.isBlacklisted(ban.user.id)) return;
      await ban.guild.bans.create(ban.user.id, { reason: "Blacklist Fucord : débannissement annulé" }).catch(() => {});
      await kami.logger.log({ guildId: ban.guild.id, category: "raid", event: "blacklist_reban", summary: `${ban.user.tag} est blacklist : débannissement annulé.`, targetId: ban.user.id });
    });

    kami.client.on(Events.GuildMemberUpdate, async (oldMember, newMember) => {
      if (!kami.perms.isBlacklistRank(newMember.id)) return;
      const added = newMember.roles.cache.filter((r) => !oldMember.roles.cache.has(r.id) && !r.managed);
      if (added.size) await newMember.roles.remove(added, "Blacklist rank Fucord").catch(() => {});
    });

    kami.actions.register("bl.add", async ({ input, actorId }) => {
      if (kami.perms.isBotOwner(input.userId)) throw new Error("Impossible de blacklist un owner.");
      kami.perms.addBlacklist(input.userId, input.reason ?? "Aucune raison", actorId);
      return { banned: await blacklistBanEverywhere(kami, input.userId, input.reason ?? "Aucune raison") };
    });
    kami.actions.register("bl.remove", async ({ input }) => {
      kami.perms.removeBlacklist(input.userId);
      return { unbanned: await blacklistUnbanEverywhere(kami.client, input.userId) };
    });
    kami.actions.register("bot.setPresence", async ({ input }) => {
      savePresence(kami, input);
      return { ok: true };
    });
    kami.actions.register("bot.setProfile", async ({ input }) => {
      if (input.username) await kami.client.user!.setUsername(input.username);
      if (input.avatarUrl) await kami.client.user!.setAvatar(input.avatarUrl);
      return { ok: true };
    });
    kami.actions.register("message.send", async ({ guild, input }) => {
      const channel = guild.channels.cache.get(input.channelId);
      if (!channel?.isTextBased() || !("send" in channel)) throw new Error("Salon introuvable ou non textuel.");
      if (!input.content && !input.embeds?.length) throw new Error("Message vide.");
      const msg = await channel.send({ content: input.content, embeds: input.embeds?.map((e) => new EmbedBuilder(e)), allowedMentions: { parse: ["roles", "users"] } });
      return { messageId: msg.id, url: msg.url };
    });

    kami.scheduler.every(
      "db-backup",
      6 * 3_600_000,
      async () => {
        const stamp = new Date().toISOString().slice(0, 13).replace(/[-T:]/g, "");
        await backupDatabase(join(paths.dbBackups, `kami-${stamp}.db`));
        const files = readdirSync(paths.dbBackups).filter((f) => f.startsWith("kami-") && f.endsWith(".db")).sort();
        for (const old of files.slice(0, Math.max(0, files.length - KEEP_DB_BACKUPS))) unlinkSync(join(paths.dbBackups, old));
      },
      { runOnStart: true },
    );
  },
};
