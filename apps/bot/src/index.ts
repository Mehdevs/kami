import { env, requireEnv } from "@kami/core";
import { runMigrations } from "@kami/core/db";
import {
  Client,
  Events,
  GatewayIntentBits,
  type Guild,
  Options,
  Partials,
  REST,
  Routes,
} from "discord.js";
import { readFileSync } from "node:fs";
import { startInternalApi } from "./framework/api";
import { handleInteraction, handleMessage } from "./framework/handler";
import { createKami, type Kami } from "./framework/kami";
import { logger } from "./logger";
import { modules } from "./modules";
import { syncIcons } from "./ui/icons";

const version = (JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string }).version;

requireEnv(["discordToken", "internalApiSecret"]);
if (env.creatorIds.length === 0) logger.warn("CREATOR_IDS est vide : personne n'a le niveau Créateur.");

runMigrations();

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildModeration,
    GatewayIntentBits.GuildExpressions,
    GatewayIntentBits.GuildIntegrations,
    GatewayIntentBits.GuildWebhooks,
    GatewayIntentBits.GuildInvites,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildPresences,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildMessageReactions,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildScheduledEvents,
    GatewayIntentBits.AutoModerationConfiguration,
    GatewayIntentBits.AutoModerationExecution,
    GatewayIntentBits.DirectMessages,
  ],
  partials: [Partials.Message, Partials.Channel, Partials.Reaction, Partials.GuildMember, Partials.User],
  makeCache: Options.cacheWithLimits({ ...Options.DefaultMakeCacheSettings, MessageManager: 300 }),
  sweepers: { ...Options.DefaultSweeperSettings, messages: { interval: 3600, lifetime: 6 * 3600 } },
  allowedMentions: { parse: ["users", "roles"], repliedUser: false },
});

const kami: Kami = createKami(client, version);

for (const mod of modules) {
  for (const command of mod.commands ?? []) kami.registry.add(command);
  for (const menu of mod.contextMenus ?? []) kami.registry.addContextMenu(menu);
}
for (const mod of modules) {
  await mod.setup?.(kami);
  logger.debug({ module: mod.name }, "Module chargé");
}

const slashBody = kami.registry.buildSlash();
const rest = new REST().setToken(env.discordToken);

async function registerSlash(guild: Guild): Promise<void> {
  try {
    await rest.put(Routes.applicationGuildCommands(client.user!.id, guild.id), { body: slashBody });
  } catch (err) {
    logger.error({ err, guildId: guild.id }, "Enregistrement des commandes slash impossible");
  }
}

client.on(Events.MessageCreate, (message) => void handleMessage(kami, message));
client.on(Events.InteractionCreate, (interaction) => void handleInteraction(kami, interaction));
client.on(Events.GuildCreate, (guild) => {
  logger.info({ guildId: guild.id, name: guild.name }, "Nouveau serveur");
  void registerSlash(guild);
});
client.on(Events.Error, (err) => logger.error({ err }, "Erreur client Discord"));
client.on(Events.Warn, (msg) => logger.warn(msg));

client.once(Events.ClientReady, async (c) => {
  logger.info({ tag: c.user.tag, guilds: c.guilds.cache.size, commands: kami.registry.all().length, slash: slashBody.length }, "Kami est en ligne");
  await rest.put(Routes.applicationCommands(c.user.id), { body: [] }).catch(() => {});
  try {
    const icons = await syncIcons(c);
    logger.info(icons, "Icônes Kami synchronisées");
  } catch (err) {
    logger.warn({ err }, "Synchronisation des icônes impossible : emojis Unicode utilisés");
  }
  for (const guild of c.guilds.cache.values()) {
    await registerSlash(guild);
    await guild.members.fetch().catch((err) => logger.warn({ err, guildId: guild.id }, "Chargement des membres impossible"));
  }
  kami.scheduler.start();
});

const api = startInternalApi(kami);

let stopping = false;
async function shutdown(signal: string): Promise<void> {
  if (stopping) return;
  stopping = true;
  logger.info({ signal }, "Arrêt de Kami…");
  kami.scheduler.stop();
  api.close();
  await client.destroy();
  kami.db.$client.close();
  process.exit(0);
}
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("unhandledRejection", (err) => logger.error({ err }, "Promesse rejetée non gérée"));
process.on("uncaughtException", (err) => logger.fatal({ err }, "Exception non gérée"));

await client.login(env.discordToken);
