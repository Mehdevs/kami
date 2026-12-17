import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { rankCard, welcomeCard } from "../src/render/cards";
import { leaderboardCard, levelUpCard } from "../src/render/community";

const out = join(process.cwd(), "..", "..", "data", "previews");
mkdirSync(out, { recursive: true });
const avatar = (n: number) => `https://cdn.discordapp.com/embed/avatars/${n % 6}.png`;
const names = ["Aiko", "Kenji", "Mira", "Sora", "Ren", "Yuki", "Un pseudo vraiment très long pour tester", "Hinata", "Kakashi", "Rock"];

writeFileSync(
  join(out, "leaderboard-rank.png"),
  await leaderboardCard({
    kanji: "番付",
    title: "Classement des niveaux",
    subtitle: "Kitsune Café · top 10",
    entries: names.map((name, i) => {
      const xp = Math.round(18450 / (i + 1));
      return { rank: i + 1, name, avatarUrl: avatar(i), value: `Niv. ${20 - i}`, sub: `${xp.toLocaleString("fr-FR")} XP · ${1234 - i * 80} messages`, ratio: 1 / (i + 1) };
    }),
  }),
);
writeFileSync(
  join(out, "leaderboard-invite.png"),
  await leaderboardCard({
    kanji: "招待",
    title: "Classement des invitations",
    subtitle: "Kitsune Café · top 5",
    entries: names.slice(0, 5).map((name, i) => ({ rank: i + 1, name, avatarUrl: avatar(i), value: `${42 - i * 7}`, sub: `${45 - i * 7} arrivées · ${3} départs · ${i} faux · ${i} bonus`, ratio: (42 - i * 7) / 42 })),
  }),
);
writeFileSync(join(out, "leaderboard-empty.png"), await leaderboardCard({ kanji: "番付", title: "Classement des niveaux", subtitle: "Serveur vide", entries: [] }));
writeFileSync(join(out, "levelup.png"), await levelUpCard({ avatarUrl: avatar(1), displayName: "Kenji", level: 13 }));
writeFileSync(join(out, "levelup-long.png"), await levelUpCard({ avatarUrl: avatar(2), displayName: "Un pseudo vraiment très très long", level: 128 }));
writeFileSync(
  join(out, "rank.png"),
  await rankCard({ avatarUrl: avatar(0), displayName: "Kenji", username: "kenji", level: 12, xpInLevel: 1240, xpForNext: 2000, totalXp: 18450, rank: 3, messages: 1234, voiceMinutes: 754 }),
);
writeFileSync(join(out, "leave.png"), await welcomeCard({ avatarUrl: avatar(3), displayName: "Kenji", guildName: "Kitsune Café", memberCount: 6, kind: "leave" }));
console.log("aperçus dans", out);
