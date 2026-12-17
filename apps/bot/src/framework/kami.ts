import { getDb, type Db } from "@kami/core/db";
import type { Client, Message } from "discord.js";
import { logger, type Logger } from "../logger";
import { ActionRegistry } from "./actions";
import { ComponentRouter } from "./components";
import { Embeds } from "./embeds";
import { EventBus } from "./events";
import { GuildLogger } from "./guildlog";
import { PermissionService } from "./permissions";
import { CommandRegistry } from "./registry";
import { Scheduler } from "./scheduler";
import { SettingsService } from "./settings";

export type UnknownCommandHook = (message: Message<true>, name: string, rest: string) => Promise<boolean>;
export type MessageHook = (message: Message<true>) => Promise<void> | void;

export interface Kami {
  client: Client;
  db: Db;
  log: Logger;
  bus: EventBus;
  settings: SettingsService;
  perms: PermissionService;
  embeds: Embeds;
  logger: GuildLogger;
  scheduler: Scheduler;
  components: ComponentRouter;
  actions: ActionRegistry;
  registry: CommandRegistry;
  /** Appelé quand un message commence par le préfixe mais ne correspond à aucune commande (commandes custom). */
  unknownCommandHooks: UnknownCommandHook[];
  startedAt: number;
  version: string;
}

export function createKami(client: Client, version: string): Kami {
  const db = getDb();
  const bus = new EventBus();
  const settings = new SettingsService(db, bus, logger);
  const embeds = new Embeds(settings);
  return {
    client,
    db,
    log: logger,
    bus,
    settings,
    perms: new PermissionService(db, bus),
    embeds,
    logger: new GuildLogger(client, db, settings, embeds, bus, logger),
    scheduler: new Scheduler(logger),
    components: new ComponentRouter(),
    actions: new ActionRegistry(),
    registry: new CommandRegistry(),
    unknownCommandHooks: [],
    startedAt: Date.now(),
    version,
  };
}
