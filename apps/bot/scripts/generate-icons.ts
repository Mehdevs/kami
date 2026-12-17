import { createCanvas, loadImage, type SKRSContext2D } from "@napi-rs/canvas";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { emojiName, type IconName, ICONS, ICONS_DIR } from "../src/ui/icons";
import { PALETTE } from "../src/ui/theme";

const SIZE = 128;
const require = createRequire(import.meta.url);
const lucideDir = join(dirname(require.resolve("lucide-static/package.json")), "icons");

function rng(seed: string): () => number {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h ^= h << 13;
    h ^= h >>> 17;
    h ^= h << 5;
    return ((h >>> 0) % 10000) / 10000;
  };
}

function roughRoundedRect(ctx: SKRSContext2D, x: number, y: number, w: number, h: number, r: number, rand: () => number, jitter: number): void {
  const pts: [number, number][] = [];
  const step = 3;
  const corner = (cx: number, cy: number, a0: number) => {
    for (let a = 0; a <= 90; a += 10) {
      const rad = ((a0 + a) * Math.PI) / 180;
      pts.push([cx + Math.cos(rad) * r, cy + Math.sin(rad) * r]);
    }
  };
  for (let px = x + r; px < x + w - r; px += step) pts.push([px, y]);
  corner(x + w - r, y + r, -90);
  for (let py = y + r; py < y + h - r; py += step) pts.push([x + w, py]);
  corner(x + w - r, y + h - r, 0);
  for (let px = x + w - r; px > x + r; px -= step) pts.push([px, y + h]);
  corner(x + r, y + h - r, 90);
  for (let py = y + h - r; py > y + r; py -= step) pts.push([x, py]);
  corner(x + r, y + r, 180);
  ctx.beginPath();
  pts.forEach(([px, py], i) => {
    const jx = px + (rand() - 0.5) * jitter;
    const jy = py + (rand() - 0.5) * jitter;
    if (i === 0) ctx.moveTo(jx, jy);
    else ctx.lineTo(jx, jy);
  });
  ctx.closePath();
}

async function render(name: IconName): Promise<Buffer> {
  const def = ICONS[name];
  const rand = rng(name);
  const canvas = createCanvas(SIZE, SIZE);
  const ctx = canvas.getContext("2d");

  roughRoundedRect(ctx, 6, 6, SIZE - 12, SIZE - 12, 24, rand, 2.2);
  ctx.fillStyle = PALETTE[def.tone];
  ctx.fill();

  roughRoundedRect(ctx, 15, 15, SIZE - 30, SIZE - 30, 16, rand, 1.4);
  ctx.strokeStyle = "rgba(247,241,230,0.85)";
  ctx.lineWidth = 3;
  ctx.stroke();

  const svg = readFileSync(join(lucideDir, `${def.lucide}.svg`), "utf8")
    .replace(/stroke="currentColor"/g, 'stroke="#F7F1E6"')
    .replace(/stroke-width="[\d.]+"/, 'stroke-width="2.3"')
    .replace(/width="24"/, 'width="66"')
    .replace(/height="24"/, 'height="66"');
  const glyph = await loadImage(Buffer.from(svg));
  ctx.drawImage(glyph, (SIZE - 66) / 2, (SIZE - 66) / 2, 66, 66);

  ctx.globalCompositeOperation = "destination-out";
  for (let i = 0; i < 140; i++) {
    ctx.globalAlpha = 0.15 + rand() * 0.45;
    ctx.beginPath();
    ctx.arc(8 + rand() * (SIZE - 16), 8 + rand() * (SIZE - 16), 0.4 + rand() * 1.6, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 6; i++) {
    ctx.globalAlpha = 0.25 + rand() * 0.35;
    ctx.beginPath();
    const edge = rand() < 0.5;
    const ex = edge ? (rand() < 0.5 ? 7 : SIZE - 7) : 10 + rand() * (SIZE - 20);
    const ey = edge ? 10 + rand() * (SIZE - 20) : rand() < 0.5 ? 7 : SIZE - 7;
    ctx.ellipse(ex, ey, 2 + rand() * 4, 1 + rand() * 2.5, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  return canvas.toBuffer("image/png");
}

mkdirSync(ICONS_DIR, { recursive: true });
const names = Object.keys(ICONS) as IconName[];
for (const name of names) writeFileSync(join(ICONS_DIR, `${emojiName(name)}.png`), await render(name));

const cols = 10;
const sheet = createCanvas(cols * 72 + 16, Math.ceil(names.length / cols) * 72 + 16);
const sctx = sheet.getContext("2d");
sctx.fillStyle = "#313338";
sctx.fillRect(0, 0, sheet.width, sheet.height);
for (const [i, name] of names.entries()) {
  const img = await loadImage(join(ICONS_DIR, `${emojiName(name)}.png`));
  sctx.drawImage(img, 8 + (i % cols) * 72 + 4, 8 + Math.floor(i / cols) * 72 + 4, 64, 64);
}
writeFileSync(join(ICONS_DIR, "_sheet.png"), sheet.toBuffer("image/png"));
console.log(`${names.length} icônes générées dans ${ICONS_DIR}`);
