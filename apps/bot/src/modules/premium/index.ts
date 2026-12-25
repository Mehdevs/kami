import { PermLevel } from "@kami/core";
import { kv } from "@kami/core/db";
import { eq } from "drizzle-orm";
import type { Kami } from "../../framework/kami";
import type { Command, KamiModule } from "../../framework/types";
import type { CardOptions } from "../../ui/v2";

export interface PremiumConfig {
  tiers: { name: string; price: string; perks?: string }[];
  paypal: string;
  crypto: { coin: string; address: string }[];
}

const STORE_URL = "https://nocta-badges.directementindirectement.workers.dev/store";

// Mêmes offres et mêmes adresses publiques que la page /store.
const DEFAULT: PremiumConfig = {
  tiers: [
    { name: "Fucord+", price: "3,99 €", perks: "cosmétiques exclusifs, badge premium, thèmes exclusifs, finitions de curseur" },
    { name: "Fucord Pro", price: "7,99 €", perks: "tout Fucord+, signets de messages, Cloud Sync, traduction intégrée" },
    { name: "Fucord Ultra", price: "12,99 €", perks: "tout Fucord Pro, IA /catchup et /rewrite" },
  ],
  paypal: "https://www.paypal.me/revyofr",
  crypto: [
    { coin: "BTC", address: "bc1qju6z55wlmhj9egw3avjyyd2jeaw90fd84sesqm" },
    { coin: "EVM", address: "0x300d5dE5e413c8ccC463225E1f553215698C41CD" },
    { coin: "TRON", address: "TTmbtgewLrNixaZ9rXc8tuEfvQPrz2SuNh" },
    { coin: "SOL", address: "7T4FfgyoFQj3ke6gNS2CsV9iZqsT4t5F2Bc4fC8yHsso" },
    { coin: "LTC", address: "ltc1qt9praqh79sxts7ty4uvz9fxjga675dg77udzjm" },
  ],
};

const COIN_HINTS: Record<string, string> = {
  EVM: "ETH, BNB, Polygon, Arbitrum, Base + USDT/USDC",
  TRON: "USDT TRC20",
  SOL: "SOL, USDC SPL",
};

export function loadPremium(kami: Kami): PremiumConfig {
  const row = kami.db.select().from(kv).where(eq(kv.key, "premium")).get();
  return structuredClone((row?.value as PremiumConfig | undefined) ?? DEFAULT);
}

function savePremium(kami: Kami, value: PremiumConfig): void {
  kami.db.insert(kv).values({ key: "premium", value }).onConflictDoUpdate({ target: kv.key, set: { value, updatedAt: Date.now() } }).run();
}

export function findTier<T extends { name: string }>(tiers: T[], query: string): T | undefined {
  const norm = (v: string) => v.toLowerCase().replace("fucord", "").replace("+", "plus").trim();
  const q = norm(query);
  return tiers.find((t) => norm(t.name) === q);
}

function paymentLines(cfg: PremiumConfig): string[] {
  const crypto = cfg.crypto.map((c) => `**${c.coin}**${COIN_HINTS[c.coin] ? ` (${COIN_HINTS[c.coin]})` : ""} : \`${c.address}\``);
  return cfg.paypal ? [`**PayPal** : ${cfg.paypal}`, ...crypto] : crypto;
}

export const premiumPaymentLines = (kami: Kami): string[] => paymentLines(loadPremium(kami));

function premiumCard(cfg: PremiumConfig): CardOptions {
  const pay = paymentLines(cfg);
  return {
    accent: "gold",
    icon: "crown",
    eyebrow: "Premium Fucord",
    title: "Passer premium",
    body: [
      cfg.tiers.map((t) => `**${t.name}** · ${t.price || "—"}${t.perks ? `\n-# ${t.perks}` : ""}`).join("\n"),
      pay.length ? `**Paiement**\n${pay.join("\n")}` : "-# Moyens de paiement bientôt disponibles.",
      `-# Paie, puis ouvre un ticket **Premium** avec une preuve (capture ou txid) : ton accès est activé à la main. [Voir la boutique](${STORE_URL})`,
    ],
  };
}

export function premiumCommand(): Command {
  return {
    name: "premium",
    aliases: ["vip"],
    description: "Offres premium Fucord et moyens de paiement",
    category: "communaute",
    level: PermLevel.Public,
    run: (ctx) => ctx.cards(premiumCard(loadPremium(ctx.kami))),
  };
}

export function premiumAdminCommand(): Command {
  return {
    name: "premiumset",
    description: "Configurer les offres et paiements premium",
    category: "bot",
    level: PermLevel.BotOwner,
    slash: { group: "config" },
    subcommands: [
      {
        name: "paypal",
        description: "Définit l'identifiant/lien PayPal",
        level: PermLevel.BotOwner,
        options: [{ name: "valeur", description: "PayPal.me/handle (vide pour retirer)", type: "string", rest: true }],
        async run(ctx) {
          const cfg = loadPremium(ctx.kami);
          const valeur = ctx.string("valeur");
          savePremium(ctx.kami, { ...cfg, paypal: (valeur ?? "").slice(0, 200) });
          return ctx.success(valeur ? "PayPal mis à jour." : "PayPal retiré.", true);
        },
      },
      {
        name: "price",
        description: "Définit le prix d'une offre",
        level: PermLevel.BotOwner,
        options: [
          { name: "offre", description: "Nom (ex : ultra, pro, +)", type: "string", required: true },
          { name: "prix", description: "Prix affiché (ex : 4,99€/mois)", type: "string", required: true, rest: true },
        ],
        async run(ctx) {
          const cfg = loadPremium(ctx.kami);
          const tier = findTier(cfg.tiers, ctx.string("offre")!);
          if (!tier) return ctx.error(`Offre introuvable. Offres : ${cfg.tiers.map((t) => t.name).join(", ")}.`);
          tier.price = ctx.string("prix")!.slice(0, 100);
          savePremium(ctx.kami, cfg);
          return ctx.success(`Prix de **${tier.name}** : ${tier.price}`);
        },
      },
      {
        name: "addcrypto",
        description: "Ajoute ou remplace une adresse crypto",
        level: PermLevel.BotOwner,
        options: [
          { name: "coin", description: "Nom (BTC, ETH, LTC, SOL…)", type: "string", required: true },
          { name: "adresse", description: "Adresse du wallet", type: "string", required: true },
        ],
        async run(ctx) {
          const cfg = loadPremium(ctx.kami);
          const coin = ctx.string("coin")!.toUpperCase().slice(0, 12);
          const address = ctx.string("adresse")!.trim().slice(0, 200);
          const rest = cfg.crypto.filter((c) => c.coin !== coin);
          savePremium(ctx.kami, { ...cfg, crypto: [...rest, { coin, address }] });
          return ctx.success(`Adresse **${coin}** enregistrée.`, true);
        },
      },
      {
        name: "delcrypto",
        description: "Retire une adresse crypto",
        level: PermLevel.BotOwner,
        options: [{ name: "coin", description: "Nom (BTC, ETH…)", type: "string", required: true }],
        async run(ctx) {
          const cfg = loadPremium(ctx.kami);
          const coin = ctx.string("coin")!.toUpperCase();
          if (!cfg.crypto.some((c) => c.coin === coin)) return ctx.error(`Aucune adresse ${coin}.`);
          savePremium(ctx.kami, { ...cfg, crypto: cfg.crypto.filter((c) => c.coin !== coin) });
          return ctx.success(`Adresse ${coin} retirée.`);
        },
      },
    ],
  };
}

export const premiumModule: KamiModule = {
  name: "premium",
  commands: [premiumCommand(), premiumAdminCommand()],
};
