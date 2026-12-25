import { PermLevel } from "@kami/core";
import { kv } from "@kami/core/db";
import { ChannelType, escapeMarkdown } from "discord.js";
import { eq } from "drizzle-orm";
import type { Kami } from "../../framework/kami";
import type { Command, KamiModule } from "../../framework/types";
import { card } from "../../ui/v2";
import { sendableChannel, v2Message } from "../community/shared";
import { type Airing, type Follow, type ListItem, MAX_FOLLOWS, nextStep, parseAiring, parseShareCode, rankItems } from "./logic";

const SITE_URL = "https://kynoflix.pages.dev";
// L'API tourne sur la même machine, dans un autre projet Docker.
const API_URL = (process.env.KYNO_API_URL || "http://host.docker.internal:25565").replace(/\/+$/, "");
const TVMAZE = "https://api.tvmaze.com";

interface Show {
  id: number;
  name: string;
  next: Airing | null;
}

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000), headers: { accept: "application/json" } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function toShow(raw: unknown): Show | null {
  const s = raw as { id?: unknown; name?: unknown; _embedded?: { nextepisode?: unknown } } | null;
  if (!s || typeof s.id !== "number" || typeof s.name !== "string") return null;
  return { id: s.id, name: s.name, next: parseAiring(s._embedded?.nextepisode) };
}

const searchShow = async (query: string) => toShow(await getJson(`${TVMAZE}/singlesearch/shows?q=${encodeURIComponent(query)}&embed=nextepisode`));
const loadShow = async (id: number) => toShow(await getJson(`${TVMAZE}/shows/${id}?embed=nextepisode`));

const keyOf = (guildId: string) => `kyno:follows:${guildId}`;

function readFollows(kami: Kami, guildId: string): Follow[] {
  const row = kami.db.select().from(kv).where(eq(kv.key, keyOf(guildId))).get();
  return Array.isArray(row?.value) ? (structuredClone(row.value) as Follow[]) : [];
}

function writeFollows(kami: Kami, guildId: string, value: Follow[]): void {
  kami.db.insert(kv).values({ key: keyOf(guildId), value }).onConflictDoUpdate({ target: kv.key, set: { value, updatedAt: Date.now() } }).run();
}

/** Modifie une série suivie en relisant la liste : une commande a pu la changer entre-temps. */
function patchFollow(kami: Kami, guildId: string, showId: number, patch: Partial<Follow>): void {
  const follows = readFollows(kami, guildId);
  const found = follows.find((f) => f.showId === showId);
  if (!found) return;
  Object.assign(found, patch);
  writeFollows(kami, guildId, follows);
}

const label = (a: Airing) => `S${a.season}E${a.number}${a.name ? ` · ${escapeMarkdown(a.name)}` : ""}`;
const when = (at: number) => `<t:${Math.floor(at / 1000)}:F> (<t:${Math.floor(at / 1000)}:R>)`;

export async function checkFollows(kami: Kami): Promise<void> {
  for (const guild of kami.client.guilds.cache.values()) {
    for (const follow of readFollows(kami, guild.id)) {
      const step = nextStep(follow, Date.now());
      if (step === "wait") continue;
      const patch: Partial<Follow> = {};
      if (step === "announce" && follow.next) {
        const channel = sendableChannel(guild, follow.channelId);
        const notice = card({
          accent: "gold",
          icon: "calendar",
          eyebrow: "Nouvel épisode",
          title: escapeMarkdown(follow.name),
          description: label(follow.next),
          body: [`[Ouvrir Kyno](${SITE_URL}/search?q=${encodeURIComponent(follow.name)})`],
        });
        await channel?.send(v2Message([notice])).catch((err: unknown) => kami.log.warn({ err, guild: guild.id }, "Annonce d'épisode non envoyée"));
        patch.announcedId = follow.next.id;
      }
      try {
        const show = await loadShow(follow.showId);
        const announced = patch.announcedId ?? follow.announcedId;
        // TVmaze garde parfois l'épisode du jour comme « prochain ».
        patch.next = show?.next && show.next.id !== announced && (step !== "skip" || show.next.at > Date.now()) ? show.next : null;
      } catch (err) {
        kami.log.warn({ err, show: follow.showId }, "TVmaze injoignable");
        if (step !== "refresh") patch.next = null;
      }
      patch.checkedAt = Date.now();
      patchFollow(kami, guild.id, follow.showId, patch);
    }
  }
}

export function kynoCommand(): Command {
  return {
    name: "kyno",
    description: "Kyno : listes partagées et sorties d'épisodes",
    category: "communaute",
    level: PermLevel.Public,
    cooldownMs: 3000,
    defaultSubcommand: "series",
    subcommands: [
      {
        name: "liste",
        description: "Affiche une liste Kyno partagée, avec ses votes",
        options: [{ name: "lien", description: "Lien ou code de partage", type: "string", required: true }],
        async run(ctx) {
          const code = parseShareCode(ctx.string("lien") ?? "");
          if (!code) return ctx.error("Donne le lien ou le code d'une liste Kyno partagée.");
          await ctx.defer();
          try {
            const [list, votes] = (await Promise.all([
              getJson(`${API_URL}/api/shared-lists/list/${code}`),
              getJson(`${API_URL}/api/shared-lists/votes/${code}`).catch(() => null),
            ])) as [{ listName?: string; username?: string; items?: (ListItem & { name?: string })[] } | null, { votes?: { type: string; id: number; votes: number }[] } | null];
            if (!list) return ctx.error("Cette liste n'existe pas, ou n'est plus partagée.");
            const ranked = rankItems((list.items ?? []).map((i) => ({ type: i.type, id: Number(i.id), title: i.title || i.name || "Sans titre" })), votes?.votes ?? []);
            const lines = ranked.slice(0, 15).map((i) => `• ${escapeMarkdown(i.title.slice(0, 100))}${i.votes ? ` · **${i.votes}** vote${i.votes > 1 ? "s" : ""}` : ""}`);
            if (ranked.length > 15) lines.push(`-# et ${ranked.length - 15} de plus`);
            return ctx.cards({
              icon: "vote",
              eyebrow: `Liste de ${escapeMarkdown(list.username ?? "Kyno")}`,
              title: escapeMarkdown(list.listName ?? "Liste"),
              description: lines.join("\n") || "Cette liste est vide.",
              body: [`[Voter sur Kyno](${SITE_URL}/list/${code})`],
            });
          } catch (err) {
            ctx.kami.log.warn({ err }, "Liste Kyno injoignable");
            return ctx.error("Kyno ne répond pas pour l'instant. Réessaie plus tard.");
          }
        },
      },
      {
        name: "suivre",
        description: "Prévient ce salon à chaque nouvel épisode d'une série",
        level: PermLevel.Mods,
        options: [
          { name: "salon", description: "Salon des annonces", type: "channel", required: true, channelTypes: [ChannelType.GuildText, ChannelType.GuildAnnouncement] },
          { name: "serie", description: "Nom de la série", type: "string", required: true, rest: true },
        ],
        async run(ctx) {
          const channel = sendableChannel(ctx.guild, ctx.channelArg("salon")?.id);
          if (!channel) return ctx.error("Je ne peux pas écrire dans ce salon.");
          await ctx.defer();
          let show: Show | null;
          try {
            show = await searchShow((ctx.string("serie") ?? "").slice(0, 100));
          } catch {
            return ctx.error("Le calendrier des séries ne répond pas. Réessaie plus tard.");
          }
          if (!show) return ctx.error("Série introuvable. Essaie avec son titre original.");
          const follows = readFollows(ctx.kami, ctx.guild.id).filter((f) => f.showId !== show.id);
          if (follows.length >= MAX_FOLLOWS) return ctx.error(`Limite de ${MAX_FOLLOWS} séries suivies atteinte.`);
          follows.push({ showId: show.id, name: show.name, channelId: channel.id, next: show.next, checkedAt: Date.now() });
          writeFollows(ctx.kami, ctx.guild.id, follows);
          return ctx.success(`**${escapeMarkdown(show.name)}** est suivie dans ${channel}. ${show.next ? `Prochain épisode : ${label(show.next)}, ${when(show.next.at)}.` : "Aucune date annoncée pour l'instant."}`);
        },
      },
      {
        name: "arreter",
        description: "Ne plus suivre une série",
        level: PermLevel.Mods,
        options: [{ name: "serie", description: "Nom de la série", type: "string", required: true, rest: true }],
        async run(ctx) {
          const query = (ctx.string("serie") ?? "").toLowerCase();
          const follows = readFollows(ctx.kami, ctx.guild.id);
          const found = follows.find((f) => f.name.toLowerCase() === query) ?? follows.find((f) => f.name.toLowerCase().includes(query));
          if (!found) return ctx.error("Cette série n'est pas suivie ici.");
          writeFollows(ctx.kami, ctx.guild.id, follows.filter((f) => f !== found));
          return ctx.success(`**${escapeMarkdown(found.name)}** n'est plus suivie.`);
        },
      },
      {
        name: "series",
        description: "Séries suivies sur ce serveur et prochaines sorties",
        async run(ctx) {
          const follows = readFollows(ctx.kami, ctx.guild.id).sort((a, b) => (a.next?.at ?? Infinity) - (b.next?.at ?? Infinity));
          return ctx.cards({
            icon: "calendar",
            eyebrow: "Kyno",
            title: "Séries suivies",
            description: follows.map((f) => `**${escapeMarkdown(f.name)}** · <#${f.channelId}>\n-# ${f.next ? `${label(f.next)}, ${when(f.next.at)}` : "Aucune date annoncée"}`).join("\n")
              || `Aucune série suivie. Un modérateur peut en ajouter avec \`${ctx.prefix}kyno suivre #salon nom de la série\`.`,
          });
        },
      },
    ],
  };
}

export const kynoModule: KamiModule = {
  name: "kyno",
  commands: [kynoCommand()],
  setup(kami) {
    kami.scheduler.every("kyno-episodes", 5 * 60_000, () => checkFollows(kami), { runOnStart: true });
  },
};
