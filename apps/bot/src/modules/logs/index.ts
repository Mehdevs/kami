import { AuditLogEvent, type ButtonInteraction, Events } from "discord.js";
import type { KamiModule } from "../../framework/types";
import { logsCommand, onLogsButton } from "./commands";
import { setupMemberLogs } from "./members";
import { setupMessageLogs } from "./messages";
import { runRetention } from "./retention";
import { setupServerLogs } from "./server";
import { AggregatedAuditTracker, AuditBuffer, type LogsState } from "./shared";
import { reconcileVoiceSessions, setupVoiceLogs } from "./voice";

export const logsModule: KamiModule = {
  name: "logs",
  commands: [logsCommand()],
  setup(kami) {
    const state: LogsState = { audit: new AuditBuffer(), aggregated: new AggregatedAuditTracker(), startedAt: Date.now() };

    kami.components.register("logs", (i, args) => onLogsButton(i as ButtonInteraction<"cached">, args, kami));

    setupMessageLogs(kami, state);
    setupMemberLogs(kami, state);
    setupVoiceLogs(kami, state);
    setupServerLogs(kami, state);

    kami.client.once(Events.ClientReady, async (client) => {
      try {
        reconcileVoiceSessions(kami, state);
      } catch (err) {
        kami.log.warn({ err }, "Réconciliation des sessions vocales impossible");
      }
      for (const guild of client.guilds.cache.values()) {
        await state.aggregated
          .prime(guild, [AuditLogEvent.MessageDelete, AuditLogEvent.MemberDisconnect, AuditLogEvent.MemberMove])
          .catch((err) => kami.log.debug({ err, guildId: guild.id }, "Initialisation du suivi d'audit impossible"));
      }
    });

    kami.client.on(Events.GuildCreate, (guild) => {
      void state.aggregated.prime(guild, [AuditLogEvent.MessageDelete, AuditLogEvent.MemberDisconnect, AuditLogEvent.MemberMove]).catch(() => {});
    });

    kami.scheduler.every("logs-retention", 24 * 3_600_000, () => runRetention(kami), { runOnStart: true });
  },
};
