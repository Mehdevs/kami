import { type Canvas, createCanvas, GlobalFonts, type Image, loadImage, type SKRSContext2D } from "@napi-rs/canvas";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { type ArtName, artPath, hasArt } from "../ui/assets";
import { PALETTE } from "../ui/theme";

export const FONT_DISPLAY = "Shippori Mincho";
export const FONT_TEXT = "Zen Kaku Gothic New";

let fontsReady = false;
export function ensureFonts(): void {
  if (fontsReady) return;
  const dir = join(process.cwd(), "assets", "fonts");
  if (existsSync(dir)) for (const f of readdirSync(dir)) if (/\.(ttf|otf)$/i.test(f)) GlobalFonts.registerFromPath(join(dir, f));
  fontsReady = true;
}

type Drawable = Image | Canvas;

function plainPaper(): Canvas {
  const canvas = createCanvas(64, 64);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = PALETTE.paper;
  ctx.fillRect(0, 0, 64, 64);
  return canvas;
}

const artCache = new Map<ArtName, Promise<Drawable>>();
export function loadArt(name: ArtName): Promise<Drawable> {
  let p = artCache.get(name);
  if (!p) artCache.set(name, (p = hasArt(name) ? loadImage(artPath(name)) : Promise.resolve(plainPaper())));
  return p;
}

/** Charge un avatar Discord (PNG 256 px) ; renvoie null si indisponible. */
export async function loadAvatar(url: string | null | undefined): Promise<Image | null> {
  if (!url) return null;
  const png = url.replace(/\.(webp|gif)(\?.*)?$/, ".png").replace(/([?&])size=\d+/, "$1size=256");
  return loadImage(png).catch(() => null);
}

export function newCanvas(w: number, h: number): { canvas: Canvas; ctx: SKRSContext2D } {
  ensureFonts();
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext("2d");
  ctx.textBaseline = "alphabetic";
  return { canvas, ctx };
}

/** Dessine une image en mode « cover » dans le rectangle donné. */
export function drawCover(ctx: SKRSContext2D, img: Drawable, x: number, y: number, w: number, h: number, focusX = 0.5, focusY = 0.5): void {
  const scale = Math.max(w / img.width, h / img.height);
  const sw = w / scale;
  const sh = h / scale;
  const sx = (img.width - sw) * focusX;
  const sy = (img.height - sh) * focusY;
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

export function roundRect(ctx: SKRSContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Fond papier washi (texture générée) avec un léger voile pour la lisibilité. */
export async function paper(ctx: SKRSContext2D, w: number, h: number, art: ArtName = "card", veil = 0.18): Promise<void> {
  drawCover(ctx, await loadArt(art), 0, 0, w, h, 0.7, 0.5);
  ctx.fillStyle = `rgba(242,235,221,${veil})`;
  ctx.fillRect(0, 0, w, h);
}

/** Avatar circulaire cerclé d'un trait de pinceau. */
export function drawAvatar(ctx: SKRSContext2D, img: Image | null, cx: number, cy: number, r: number, ring: string = PALETTE.vermillion): void {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();
  if (img) ctx.drawImage(img, cx - r, cy - r, r * 2, r * 2);
  else {
    ctx.fillStyle = PALETTE.paperDeep;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  }
  ctx.restore();
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.arc(cx + (i - 1.5) * 0.6, cy + (i % 2) * 0.6, r + 6 + i * 0.8, -0.2 + i * 0.05, Math.PI * 2 - 0.35 + i * 0.07);
    ctx.strokeStyle = ring;
    ctx.globalAlpha = 0.55 + i * 0.12;
    ctx.lineWidth = 7 - i;
    ctx.lineCap = "round";
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/** Barre de progression façon trait de pinceau. */
export function brushBar(ctx: SKRSContext2D, x: number, y: number, w: number, h: number, ratio: number, color: string = PALETTE.vermillion): void {
  const r = Math.max(0, Math.min(1, ratio));
  roundRect(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = "rgba(27,27,27,0.12)";
  ctx.fill();
  if (r <= 0) return;
  const fw = Math.max(h, w * r);
  for (let i = 0; i < 5; i++) {
    roundRect(ctx, x + i * 0.8, y + (i - 2) * 0.9, fw - i * 1.6, h - Math.abs(i - 2) * 1.2, h / 2);
    ctx.fillStyle = color;
    ctx.globalAlpha = i === 2 ? 1 : 0.35;
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.beginPath();
  ctx.arc(x + fw - h / 2, y + h / 2, h / 2 + 2, -Math.PI / 2, Math.PI / 2);
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.5;
  ctx.fill();
  ctx.globalAlpha = 1;
}

/** Sceau hanko carré avec du texte (kanji ou chiffres). */
export function hanko(ctx: SKRSContext2D, x: number, y: number, size: number, label: string, color: string = PALETTE.vermillion, sub?: string): void {
  ctx.save();
  ctx.translate(x + size / 2, y + size / 2);
  ctx.rotate(-0.06);
  roundRect(ctx, -size / 2, -size / 2, size, size, size * 0.14);
  ctx.fillStyle = color;
  ctx.fill();
  roundRect(ctx, -size / 2 + size * 0.08, -size / 2 + size * 0.08, size * 0.84, size * 0.84, size * 0.1);
  ctx.strokeStyle = "rgba(247,241,230,0.9)";
  ctx.lineWidth = Math.max(2, size * 0.03);
  ctx.stroke();
  ctx.fillStyle = "#F7F1E6";
  ctx.textAlign = "center";
  const main = fitFont(ctx, label, size * 0.72, FONT_DISPLAY, sub ? size * 0.42 : size * 0.5, 14, "800");
  ctx.font = main;
  ctx.fillText(label, 0, sub ? size * 0.04 : size * 0.17);
  if (sub) {
    ctx.font = `700 ${Math.round(size * 0.15)}px "${FONT_TEXT}"`;
    ctx.fillText(sub, 0, size * 0.3);
  }
  ctx.restore();
}

/** Police réduite jusqu'à ce que le texte tienne dans `maxWidth`. */
export function fitFont(ctx: SKRSContext2D, text: string, maxWidth: number, family: string, start: number, min = 12, weight = "700"): string {
  let size = start;
  ctx.font = `${weight} ${size}px "${family}"`;
  while (size > min && ctx.measureText(text).width > maxWidth) {
    size -= 2;
    ctx.font = `${weight} ${size}px "${family}"`;
  }
  return ctx.font;
}

export function ellipsize(ctx: SKRSContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxWidth) t = t.slice(0, -1);
  return `${t}…`;
}

export function wrapLines(ctx: SKRSContext2D, text: string, maxWidth: number, maxLines = 3): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
      if (lines.length === maxLines) break;
    } else line = test;
  }
  if (lines.length < maxLines && line) lines.push(line);
  if (lines.length === maxLines && words.join(" ") !== lines.join(" ")) lines[maxLines - 1] = ellipsize(ctx, lines[maxLines - 1]!, maxWidth);
  return lines;
}

export function compact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")} M`;
  if (n >= 10_000) return `${Math.round(n / 1000)} k`;
  return n.toLocaleString("fr-FR");
}

export function png(canvas: Canvas): Buffer {
  return canvas.toBuffer("image/png");
}
