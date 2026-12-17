import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { statsCard } from "../src/render/stats";

const out = join(process.cwd(), "..", "..", "data", "previews");
mkdirSync(out, { recursive: true });
const labels = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "auj."];
const counts = [142, 318, 276, 451, 389, 1204, 237];

writeFileSync(
  join(out, "stats.png"),
  await statsCard({
    guildName: "Kitsune Café",
    members: 48,
    online: 17,
    messages24h: 237,
    messages7d: counts.reduce((a, b) => a + b, 0),
    voiceMinutes7d: 1874,
    sanctions7d: 3,
    raidEvents7d: 1,
    daily: labels.map((label, i) => ({ label, count: counts[i]! })),
    topChannels: [
      { name: "général", count: 1420 },
      { name: "memes", count: 612 },
      { name: "un-salon-au-nom-vraiment-tres-long-pour-tester", count: 288 },
    ],
    generatedAt: Date.now(),
  }),
);

writeFileSync(
  join(out, "stats-empty.png"),
  await statsCard({
    guildName: "Test Kami",
    members: 3,
    online: 1,
    messages24h: 0,
    messages7d: 0,
    voiceMinutes7d: 0,
    sanctions7d: 0,
    raidEvents7d: 0,
    daily: labels.map((label) => ({ label, count: 0 })),
    topChannels: [],
    generatedAt: Date.now(),
  }),
);
console.log("aperçus dans", out);
