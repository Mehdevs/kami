import { applySecurLevel } from "@kami/core/settings";
import { Events } from "discord.js";
import type { KamiModule } from "../../framework/types";
import { lockAll } from "../moderation/lock";
import { onAuditEntry } from "./audit";
import { antiraidCommands } from "./commands";
import { conf, windows } from "./common";
import { onJoin, raidmodeAutoDisable, setRaidmode } from "./joins";
import { onMessage } from "./messages";
import { debounceSnapshot, snapshotChannel, snapshotGuild, snapshotRole } from "./snapshots";

export const antiraidModule: KamiModule = {
  name: "antiraid",
  commands: antiraidCommands(),
  setup(kami) {
    const c = kami.client;
    const safe = (label: string, fn: () => Promise<unknown>) =>
      fn().catch((err) => kami.log.error({ err }, `Anti-raid : erreur (${label})`));

    c.on(Events.GuildAuditLogEntryCreate, (entry, guild) => void safe("audit", () => onAuditEntry(kami, entry, guild)));
    c.on(Events.MessageCreate, (message) => void safe("message", () => onMessage(kami, message)));
    c.on(Events.GuildMemberAdd, (member) => void safe("join", () => onJoin(kami, member)));

    c.on(Events.ChannelCreate, (ch) => debounceSnapshot(`c:${ch.id}`, () => snapshotChannel(kami, ch)));
    c.on(Events.ChannelUpdate, (_old, ch) => {
      if (!ch.isDMBased() && !ch.isThread()) debounceSnapshot(`c:${ch.id}`, () => snapshotChannel(kami, ch));
    });
    c.on(Events.ChannelDelete, (ch) => {
      if (!ch.isDMBased() && !ch.isThread()) snapshotChannel(kami, ch);
    });
    c.on(Events.GuildRoleCreate, (role) => debounceSnapshot(`r:${role.id}`, () => snapshotRole(kami, role)));
    c.on(Events.GuildRoleUpdate, (_old, role) => debounceSnapshot(`r:${role.id}`, () => snapshotRole(kami, role)));

    kami.actions.register("antiraid.raidmode", async ({ guild, input, actorId }) => {
      setRaidmode(kami, guild, input.enabled);
      await kami.logger.log({ guildId: guild.id, category: "raid", event: input.enabled ? "raidmode_on" : "raidmode_off", summary: `Mode raid ${input.enabled ? "activé" : "désactivé"} depuis le dashboard`, actorId });
      return { raidmode: input.enabled };
    });
    kami.actions.register("antiraid.secur", async ({ guild, input }) => {
      kami.settings.set(guild.id, "antiraid", applySecurLevel(conf(kami, guild.id), input.level));
      return { level: input.level };
    });
    kami.actions.register("antiraid.lockAll", async ({ guild, input, actorId }) => {
      const n = await lockAll(guild, input.locked, `Fucord : ${input.locked ? "verrouillage" : "déverrouillage"} général (dashboard)`);
      await kami.logger.log({ guildId: guild.id, category: "raid", event: input.locked ? "lock_all" : "unlock_all", summary: `${n} salon(s) ${input.locked ? "verrouillé(s)" : "déverrouillé(s)"} depuis le dashboard`, actorId });
      return { channels: n };
    });
    kami.actions.register("antiraid.snapshot", async ({ guild }) => {
      snapshotGuild(kami, guild);
      return { channels: guild.channels.cache.size, roles: guild.roles.cache.size };
    });

    kami.scheduler.every("antiraid-snapshot", 10 * 60_000, () => {
      for (const guild of kami.client.guilds.cache.values()) snapshotGuild(kami, guild);
    }, { runOnStart: true });
    kami.scheduler.every("antiraid-raidmode", 30_000, () => raidmodeAutoDisable(kami));
    kami.scheduler.every("antiraid-gc", 5 * 60_000, () => windows.gc(3_600_000));
  },
};
