import { PALETTE } from "../ui/theme";
import {
  brushBar,
  drawAvatar,
  ellipsize,
  FONT_DISPLAY,
  FONT_TEXT,
  fitFont,
  hanko,
  loadAvatar,
  newCanvas,
  paper,
  png,
} from "./core";

export interface LeaderboardEntry {
  rank: number;
  name: string;
  avatarUrl: string | null;
  /** Valeur principale affichée à droite (ex : « Niv. 12 »). */
  value: string;
  /** Ligne secondaire sous le nom (ex : « 18 450 XP »). */
  sub: string;
  /** Remplissage de la barre (0–1), relatif au premier du classement. */
  ratio: number;
}

export interface LeaderboardInput {
  /** Kanji décoratif à gauche du titre. */
  kanji: string;
  title: string;
  subtitle: string;
  entries: LeaderboardEntry[];
}

const PODIUM = [PALETTE.vermillion, PALETTE.gold, PALETTE.indigo];

/** Classement « banzuke » 1200 px de large : sceaux pour le podium, avatars, barres au pinceau. */
export async function leaderboardCard(i: LeaderboardInput): Promise<Buffer> {
  const W = 1200;
  const ROW = 88;
  const TOP = 200;
  const rows = i.entries.slice(0, 10);
  const H = TOP + Math.max(1, rows.length) * ROW + 44;
  const { canvas, ctx } = newCanvas(W, H);
  await paper(ctx, W, H, "card", 0.14);
  const fade = ctx.createLinearGradient(0, H * 0.72, 0, H * 0.87);
  fade.addColorStop(0, "rgba(242,235,221,0)");
  fade.addColorStop(1, "rgba(242,235,221,0.97)");
  ctx.fillStyle = fade;
  ctx.fillRect(0, H * 0.72, W, H * 0.28);

  ctx.textAlign = "left";
  ctx.fillStyle = PALETTE.vermillion;
  ctx.font = `800 76px "${FONT_DISPLAY}"`;
  ctx.fillText(i.kanji, 60, 128);
  const kanjiWidth = ctx.measureText(i.kanji).width;
  ctx.fillStyle = PALETTE.ink;
  ctx.font = fitFont(ctx, i.title, W - 140 - kanjiWidth - 60, FONT_DISPLAY, 54, 30, "800");
  ctx.fillText(i.title, 90 + kanjiWidth, 108);
  ctx.fillStyle = PALETTE.stone;
  ctx.font = `500 26px "${FONT_TEXT}"`;
  ctx.fillText(ellipsize(ctx, i.subtitle, W - 160 - kanjiWidth), 92 + kanjiWidth, 148);
  ctx.fillStyle = PALETTE.vermillion;
  ctx.fillRect(60, 174, 90, 4);
  ctx.fillStyle = "rgba(27,27,27,0.18)";
  ctx.fillRect(160, 175, W - 220, 2);

  if (!rows.length) {
    ctx.fillStyle = PALETTE.stone;
    ctx.font = `500 30px "${FONT_TEXT}"`;
    ctx.fillText("Aucune donnée pour le moment.", 60, TOP + 52);
    return png(canvas);
  }

  const avatars = await Promise.all(rows.map((r) => loadAvatar(r.avatarUrl)));
  rows.forEach((r, idx) => {
    const y = TOP + idx * ROW;
    if (idx % 2 === 0) {
      ctx.fillStyle = "rgba(27,27,27,0.035)";
      ctx.fillRect(40, y + 4, W - 80, ROW - 8);
    }
    if (r.rank <= 3) hanko(ctx, 56, y + 14, 60, String(r.rank), PODIUM[r.rank - 1]);
    else {
      ctx.textAlign = "center";
      ctx.fillStyle = PALETTE.stone;
      ctx.font = `800 34px "${FONT_DISPLAY}"`;
      ctx.fillText(String(r.rank), 86, y + 56);
      ctx.textAlign = "left";
    }
    drawAvatar(ctx, avatars[idx] ?? null, 172, y + ROW / 2, 28, r.rank <= 3 ? PODIUM[r.rank - 1] : PALETTE.stone);

    ctx.textAlign = "left";
    ctx.fillStyle = PALETTE.ink;
    ctx.font = `800 31px "${FONT_DISPLAY}"`;
    ctx.fillText(ellipsize(ctx, r.name, 440), 222, y + 42);
    ctx.fillStyle = PALETTE.stone;
    ctx.font = `500 21px "${FONT_TEXT}"`;
    ctx.fillText(ellipsize(ctx, r.sub, 440), 224, y + 70);

    brushBar(ctx, 700, y + 38, 290, 14, r.ratio, r.rank <= 3 ? PODIUM[r.rank - 1] : PALETTE.stone);
    ctx.textAlign = "right";
    ctx.fillStyle = PALETTE.ink;
    ctx.font = `700 28px "${FONT_TEXT}"`;
    ctx.fillText(ellipsize(ctx, r.value, 130), W - 50, y + 56);
  });
  return png(canvas);
}

export interface LevelUpInput {
  avatarUrl: string | null;
  displayName: string;
  level: number;
}

/** Carte compacte 1100×300 de passage de niveau. */
export async function levelUpCard(i: LevelUpInput): Promise<Buffer> {
  const W = 1100;
  const H = 300;
  const { canvas, ctx } = newCanvas(W, H);
  await paper(ctx, W, H, "card", 0.1);

  drawAvatar(ctx, await loadAvatar(i.avatarUrl), 160, 150, 96);

  ctx.textAlign = "left";
  ctx.fillStyle = PALETTE.vermillion;
  ctx.font = `800 34px "${FONT_DISPLAY}"`;
  ctx.fillText("昇段", 300, 100);
  ctx.fillStyle = PALETTE.stone;
  ctx.font = `700 22px "${FONT_TEXT}"`;
  ctx.fillText("NIVEAU SUPÉRIEUR", 380, 96);

  ctx.fillStyle = PALETTE.ink;
  ctx.font = fitFont(ctx, i.displayName, 480, FONT_DISPLAY, 58, 28, "800");
  ctx.fillText(ellipsize(ctx, i.displayName, 480), 296, 172);
  ctx.fillStyle = PALETTE.inkSoft;
  ctx.font = `500 28px "${FONT_TEXT}"`;
  ctx.fillText(`atteint le niveau ${i.level}`, 300, 222);

  hanko(ctx, 852, 52, 186, String(i.level), PALETTE.vermillion, "NIVEAU");
  return png(canvas);
}
