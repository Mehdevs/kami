import type { ButtonInteraction } from "discord.js";
import type { KamiModule } from "../../framework/types";
import { backupCommand, onBackupButton, registerBackupActions } from "./backup/command";
import { customCommand, registerCustomHook } from "./custom";
import { embedCommand, setupEmbedBuilder } from "./embed";
import { emojiCommand } from "./emoji";
import { infoCommands } from "./info";
import { sayCommand } from "./say";
import { setppCommand, setupSetpp } from "./setpp";
import { setupSnipe, snipeCommands } from "./snipe";

export const utilityModule: KamiModule = {
  name: "utility",
  commands: [...infoCommands(), ...snipeCommands(), sayCommand(), embedCommand(), emojiCommand(), customCommand(), backupCommand(), setppCommand()],
  setup(kami) {
    setupSnipe(kami);
    setupSetpp(kami);
    setupEmbedBuilder(kami);
    registerCustomHook(kami);
    registerBackupActions(kami);
    kami.components.register("bkp", (i, args) => onBackupButton(i as ButtonInteraction<"cached">, args, kami));
  },
};
