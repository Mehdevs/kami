import { PermLevel } from "@kami/core";
import { kv } from "@kami/core/db";
import { eq } from "drizzle-orm";
import type { Kami } from "../../framework/kami";
import type { Command, KamiModule } from "../../framework/types";
import type { CardOptions } from "../../ui/v2";

export interface PremiumConfig {
  tiers: { name: string; price: string }[];
  paypal: string;
  crypto: { coin: string; address: string }[];
}

const DEFAULT: PremiumConfig = {
  tiers: [
    { name: "Fucord Ultra", price: "" },
    { name: "Fucord Pro", price: "" },
    { name: "Fucord+", price: "" },
  ],
  paypal: "",
  crypto: [],
};

export function loadPremium(kami: Kami): PremiumConfig {
  const row = kami.db.select().from(kv).where(eq(kv.key, "premium")).get();
  return (row?.value as PremiumConfig | undefined) ?? DEFAULT;
}

function savePremium(kami: Kami, value: PremiumConfig): void {
  kami.db.insert(kv).values({ key: "premium", value }).onConflictDoUpdate({ target: kv.key, set: { value, updatedAt: Date.now() } }).run();
}

export function premiumPaymentLines(kami: Kami): string[] {
  const cfg = loadPremium(kami);
  const lines: string[] = [];
  if (cfg.paypal) lines.push(`**PayPal** : ${cfg.paypal}`);
  for (const c of cfg.crypto) lines.push(`**${c.coin}** : \`${c.address}\``);
  return lines;
}

function premiumCard(cfg: PremiumConfig): CardOptions {
  const pay = [...(cfg.paypal ? [`**PayPal** : ${cfg.paypal}`] : []), ...cfg.crypto.map((c) => `**${c.coin}** : \`${c.address}\``)];
  return {
    accent: "gold",
    icon: "crown",
    eyebrow: "Premium Fucord",
    title: "Passer premium",
    fields: cfg.tiers.map((t) => ({ name: t.name, value: t.price || "—", inline: true })),
    body: [
      pay.length ? `**Paiement**\n${pay.join("\n")}` : "-# Moyens de paiement bientôt disponibles.",
      "-# Paie puis ouvre un ticket **Premium** avec une preuve (capture ou txid) — ton rôle est attribué à la main.",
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
    slash: { group: "community" },
    defaultSubcommand: "show",
    subcommands: [
      { name: "show", description: "Affiche les offres et comment payer", run: (ctx) => ctx.cards(premiumCard(loadPremium(ctx.kami))) },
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
          const q = ctx.string("offre")!.toLowerCase();
          const tier = cfg.tiers.find((t) => t.name.toLowerCase().includes(q));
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
  commands: [premiumCommand()],
};
