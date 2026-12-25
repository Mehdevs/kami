import type { KamiModule } from "../framework/types";
import { antiraidModule } from "./antiraid";
import { communityModule } from "./community";
import { coreModule } from "./core";
import { kynoModule } from "./kyno";
import { logsModule } from "./logs";
import { moderationModule } from "./moderation";
import { premiumModule } from "./premium";
import { setupModule } from "./setup";
import { statsModule } from "./stats";
import { ticketsModule } from "./tickets";
import { utilityModule } from "./utility";

export const modules: KamiModule[] = [
  coreModule,
  logsModule,
  antiraidModule,
  moderationModule,
  utilityModule,
  communityModule,
  kynoModule,
  premiumModule,
  ticketsModule,
  setupModule,
  statsModule,
];
