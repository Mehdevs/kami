import type { SKRSContext2D } from "@napi-rs/canvas";
import { PALETTE } from "../ui/theme";
import { compact, ellipsize, FONT_DISPLAY, FONT_TEXT, fitFont, hanko, newCanvas, paper, png, roundRect } from "./core";

export interface StatsDay {
  label: string;
  count: number;
}

export interface StatsData {
  guildName: string;
  members: number;
  online: number;
  messages24h: number;
  messages7d: number;
  voiceMinutes7d: number;
  sanctions7d: number;
  raidEvents7d: number;
  daily: StatsDay[];
  topChannels: { name: string; count: number }[];
  generatedAt: number;
}

export function formatVoice(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = minutes / 60;
  return h >= 100 ? `${Math.round(h)} h` : `${h.toFixed(1).replace(/\.0$/, "").replace(".", ",")} h`;
}

function tile(ctx: SKRSContext2D, x: number, y: number, w: number, h: number, value: string, label: string, accent: string = PALETTE.vermillion, sub?: { text: string; color: string }): void {
  roundRect(ctx, x, y, w, h, 18);
  ctx.fillStyle = "rgba(255,252,245,0.55)";
  ctx.fill();
  ctx.strokeStyle = "rgba(27,27,27,0.10)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = accent;
  ctx.fillRect(x + 22, y + 22, 34, 4);
  ctx.textAlign = "left";
  ctx.fillStyle = PALETTE.ink;
  ctx.font = fitFont(ctx, value, w - 44, FONT_DISPLAY, 52, 26, "800");
  ctx.fillText(value, x + 22, y + 86);
  ctx.fillStyle = PALETTE.stone;
  ctx.font = `700 19px "${FONT_TEXT}"`;
  ctx.fillText(ellipsize(ctx, label, w - 40), x + 22, y + 116);
  if (sub) {
    ctx.fillStyle = sub.color;
    ctx.font = `700 18px "${FONT_TEXT}"`;
    ctx.fillText(ellipsize(ctx, sub.text, w - 44), x + 22, y + 140);
  }
}

function columnPath(ctx: SKRSContext2D, x: number, top: number, w: number, baseY: number): void {
  const r = Math.max(0, Math.min(12, w / 2, (baseY - top) / 2));
  ctx.beginPath();
  ctx.moveTo(x, baseY);
  ctx.lineTo(x, top + r);
  ctx.arcTo(x, top, x + r, top, r);
  ctx.lineTo(x + w - r, top);
  ctx.arcTo(x + w, top, x + w, top + r, r);
  ctx.lineTo(x + w, baseY);
  ctx.closePath();
}

/** Colonne façon trait de pinceau : un corps plein et un léger halo décalé. */
function brushColumn(ctx: SKRSContext2D, x: number, baseY: number, w: number, h: number, color: string): void {
  if (h <= 0) return;
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.25;
  columnPath(ctx, x - 2, baseY - h - 3, w + 4, baseY);
  ctx.fill();
  ctx.globalAlpha = 1;
  columnPath(ctx, x, baseY - h, w, baseY);
  ctx.fill();
}

/** Tableau de bord 1200×675 : tuiles de chiffres clés, activité sur 7 jours, salons les plus actifs. */
export async function statsCard(d: StatsData): Promise<Buffer> {
  const W = 1200;
  const H = 675;
  const { canvas, ctx } = newCanvas(W, H);
  await paper(ctx, W, H, "card", 0.22);
  // La texture « card » porte un petit sceau décoratif qui tomberait sous le graphique.
  const patch = ctx.createRadialGradient(615, 625, 0, 615, 625, 70);
  patch.addColorStop(0, "rgba(242,235,221,1)");
  patch.addColorStop(0.7, "rgba(242,235,221,0.95)");
  patch.addColorStop(1, "rgba(242,235,221,0)");
  ctx.fillStyle = patch;
  ctx.fillRect(540, 550, 150, 125);

  ctx.textAlign = "left";
  ctx.fillStyle = PALETTE.vermillion;
  ctx.font = `700 22px "${FONT_TEXT}"`;
  ctx.fillText("TABLEAU DE BORD · 7 DERNIERS JOURS", 48, 66);
  ctx.fillStyle = PALETTE.ink;
  ctx.font = fitFont(ctx, d.guildName, 900, FONT_DISPLAY, 54, 30, "800");
  ctx.fillText(ellipsize(ctx, d.guildName, 900), 46, 126);
  hanko(ctx, 1046, 34, 112, "統計", PALETTE.vermillion);

  const tiles: [string, string, string?, { text: string; color: string }?][] = [
    [compact(d.members), "Membres", PALETTE.indigo],
    [compact(d.online), "En ligne", PALETTE.moss],
    [compact(d.messages24h), "Messages 24 h"],
    [compact(d.messages7d), "Messages 7 j"],
    [formatVoice(d.voiceMinutes7d), "Vocal 7 j", PALETTE.indigo],
    [
      compact(d.sanctions7d),
      "Sanctions 7 j",
      PALETTE.gold,
      d.raidEvents7d > 0 ? { text: `${d.raidEvents7d} alerte${d.raidEvents7d > 1 ? "s" : ""} raid`, color: PALETTE.blood } : { text: "Aucun raid", color: PALETTE.moss },
    ],
  ];
  const gap = 16;
  const tw = (W - 96 - gap * (tiles.length - 1)) / tiles.length;
  tiles.forEach(([value, label, accent, sub], i) => tile(ctx, 48 + i * (tw + gap), 160, tw, 158, value, label, accent, sub));

  const cx = 48;
  const cy = 350;
  const cw = 700;
  const ch = 286;
  roundRect(ctx, cx, cy, cw, ch, 18);
  ctx.fillStyle = "rgba(255,252,245,0.45)";
  ctx.fill();
  ctx.fillStyle = PALETTE.ink;
  ctx.font = `800 26px "${FONT_DISPLAY}"`;
  ctx.fillText("Activité des messages", cx + 26, cy + 44);
  const max = Math.max(1, ...d.daily.map((x) => x.count));
  const baseY = cy + ch - 46;
  const top = cy + 88;
  const slot = (cw - 52) / d.daily.length;
  const bw = Math.min(54, slot * 0.56);
  ctx.strokeStyle = "rgba(27,27,27,0.25)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx + 26, baseY + 1);
  ctx.lineTo(cx + cw - 26, baseY + 1);
  ctx.stroke();
  d.daily.forEach((day, i) => {
    const x = cx + 26 + i * slot + (slot - bw) / 2;
    const h = Math.round(((baseY - top) * day.count) / max);
    const last = i === d.daily.length - 1;
    brushColumn(ctx, x, baseY, bw, Math.max(day.count ? 6 : 0, h), last ? PALETTE.vermillion : PALETTE.inkSoft);
    ctx.textAlign = "center";
    ctx.fillStyle = last ? PALETTE.vermillion : PALETTE.ink;
    ctx.font = `700 19px "${FONT_TEXT}"`;
    ctx.fillText(compact(day.count), x + bw / 2, baseY - h - 10);
    ctx.fillStyle = PALETTE.stone;
    ctx.font = `700 18px "${FONT_TEXT}"`;
    ctx.fillText(day.label, x + bw / 2, baseY + 30);
  });

  const px = 772;
  const pw = W - 48 - px;
  roundRect(ctx, px, cy, pw, ch, 18);
  ctx.fillStyle = "rgba(255,252,245,0.45)";
  ctx.fill();
  ctx.textAlign = "left";
  ctx.fillStyle = PALETTE.ink;
  ctx.font = `800 26px "${FONT_DISPLAY}"`;
  ctx.fillText("Salons les plus actifs", px + 24, cy + 44);
  const topMax = Math.max(1, ...d.topChannels.map((c) => c.count));
  if (!d.topChannels.length) {
    ctx.fillStyle = PALETTE.stone;
    ctx.font = `500 22px "${FONT_TEXT}"`;
    ctx.fillText("Pas encore de messages.", px + 24, cy + 110);
  }
  d.topChannels.slice(0, 3).forEach((c, i) => {
    const y = cy + 84 + i * 66;
    hanko(ctx, px + 22, y, 44, String(i + 1), i === 0 ? PALETTE.vermillion : PALETTE.inkSoft);
    ctx.textAlign = "left";
    ctx.fillStyle = PALETTE.ink;
    ctx.font = `700 22px "${FONT_TEXT}"`;
    ctx.fillText(ellipsize(ctx, `#${c.name}`, pw - 190), px + 84, y + 20);
    ctx.textAlign = "right";
    ctx.fillStyle = PALETTE.stone;
    ctx.font = `700 19px "${FONT_TEXT}"`;
    ctx.fillText(compact(c.count), px + pw - 24, y + 20);
    roundRect(ctx, px + 84, y + 32, pw - 108, 8, 4);
    ctx.fillStyle = "rgba(27,27,27,0.10)";
    ctx.fill();
    roundRect(ctx, px + 84, y + 32, Math.max(8, ((pw - 108) * c.count) / topMax), 8, 4);
    ctx.fillStyle = i === 0 ? PALETTE.vermillion : PALETTE.inkSoft;
    ctx.fill();
  });

  ctx.textAlign = "right";
  ctx.fillStyle = PALETTE.stone;
  ctx.font = `500 17px "${FONT_TEXT}"`;
  const when = new Date(d.generatedAt).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  ctx.fillText(`神 Kami · mis à jour le ${when.replace(" ", " à ")}`, W - 48, H - 16);
  return png(canvas);
}
