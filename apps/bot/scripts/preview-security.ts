import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { raidAlertCard } from "../src/render/security";

const out = join(process.cwd(), "..", "..", "data", "previews");
mkdirSync(out, { recursive: true });
writeFileSync(
  join(out, "raid-alert.png"),
  await raidAlertCard({
    moduleLabel: "Anti-suppression de salon",
    action: "Suppression du salon #annonces par un membre non autorisé. Le salon a été recréé avec ses permissions.",
    executor: { name: "Raider", tag: "raider_0001", avatarUrl: "https://cdn.discordapp.com/embed/avatars/3.png" },
    punishment: "Bannissement",
    restored: true,
    at: Date.now(),
  }),
);
writeFileSync(
  join(out, "raid-alert-joins.png"),
  await raidAlertCard({ moduleLabel: "Anti-massjoin", action: "12 arrivées en 10 secondes : mode raid activé automatiquement.", executor: null, punishment: "Mode raid", restored: false, at: Date.now() }),
);
console.log("aperçus dans", out);
