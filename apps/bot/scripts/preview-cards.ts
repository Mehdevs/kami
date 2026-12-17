import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { rankCard, welcomeCard } from "../src/render/cards";

const out = join(process.cwd(), "..", "..", "data", "previews");
mkdirSync(out, { recursive: true });
const avatar = "https://cdn.discordapp.com/embed/avatars/0.png";
writeFileSync(
  join(out, "rank.png"),
  await rankCard({ avatarUrl: avatar, displayName: "Kenji", username: "kenji", level: 12, xpInLevel: 1240, xpForNext: 2000, totalXp: 18450, rank: 3, messages: 1234, voiceMinutes: 754 }),
);
writeFileSync(join(out, "welcome.png"), await welcomeCard({ avatarUrl: avatar, displayName: "Kenji", guildName: "Kitsune Café", memberCount: 7, kind: "welcome" }));
console.log("aperçus dans", out);
