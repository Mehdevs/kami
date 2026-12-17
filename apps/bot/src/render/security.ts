import { PALETTE } from "../ui/theme";
import { drawAvatar, drawCover, ellipsize, FONT_DISPLAY, FONT_TEXT, fitFont, hanko, loadArt, loadAvatar, newCanvas, png, wrapLines } from "./core";

export interface RaidAlertInput {
  moduleLabel: string;
  action: string;
  executor: { name: string; tag: string; avatarUrl: string | null } | null;
  punishment: string | null;
  restored: boolean;
  at: number;
}

const PAPER_TEXT = "#F2EBDD";
const PAPER_SOFT = "rgba(242,235,221,0.72)";

/** Carte d'alerte anti-raid 1200×400 sur l'illustration du château dans l'orage. */
export async function raidAlertCard(i: RaidAlertInput): Promise<Buffer> {
  const W = 1200;
  const H = 400;
  const { canvas, ctx } = newCanvas(W, H);
  drawCover(ctx, await loadArt("raid"), 0, 0, W, H, 0.85, 0.35);

  const veil = ctx.createLinearGradient(0, 0, 820, 0);
  veil.addColorStop(0, "rgba(14,12,11,0.94)");
  veil.addColorStop(0.62, "rgba(14,12,11,0.82)");
  veil.addColorStop(1, "rgba(14,12,11,0)");
  ctx.fillStyle = veil;
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = PALETTE.blood;
  ctx.fillRect(0, 0, 10, H);

  const x = 56;
  ctx.textAlign = "left";
  ctx.fillStyle = PALETTE.vermillion;
  ctx.font = `700 24px "${FONT_TEXT}"`;
  ctx.fillText("ALERTE ANTI-RAID", x, 72);
  const eyebrowW = ctx.measureText("ALERTE ANTI-RAID").width;
  ctx.fillStyle = PAPER_SOFT;
  ctx.font = `500 22px "${FONT_TEXT}"`;
  const when = new Date(i.at).toLocaleString("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  ctx.fillText(`·  ${when}`, x + eyebrowW + 14, 72);

  ctx.fillStyle = PAPER_TEXT;
  ctx.font = fitFont(ctx, i.moduleLabel, 640, FONT_DISPLAY, 60, 32, "800");
  ctx.fillText(ellipsize(ctx, i.moduleLabel, 640), x - 2, 142);

  ctx.fillStyle = PAPER_SOFT;
  ctx.font = `500 26px "${FONT_TEXT}"`;
  wrapLines(ctx, i.action, 640, 2).forEach((line, n) => ctx.fillText(line, x, 192 + n * 36));

  const by = 300;
  if (i.executor) {
    drawAvatar(ctx, await loadAvatar(i.executor.avatarUrl), x + 34, by, 34, PALETTE.vermillion);
    ctx.fillStyle = PAPER_TEXT;
    ctx.font = `700 26px "${FONT_TEXT}"`;
    ctx.fillText(ellipsize(ctx, i.executor.name, 330), x + 86, by - 4);
    ctx.fillStyle = PAPER_SOFT;
    ctx.font = `500 21px "${FONT_TEXT}"`;
    ctx.fillText(ellipsize(ctx, `@${i.executor.tag}`, 330), x + 86, by + 26);
  } else {
    ctx.fillStyle = PAPER_SOFT;
    ctx.font = `500 24px "${FONT_TEXT}"`;
    ctx.fillText("Auteur inconnu", x, by + 8);
  }

  const sealSize = 96;
  const sealX = 500;
  const sealY = 252;
  hanko(ctx, sealX, sealY, sealSize, "警", PALETTE.blood);
  if (i.punishment) {
    ctx.textAlign = "center";
    ctx.fillStyle = PAPER_TEXT;
    ctx.font = `700 19px "${FONT_TEXT}"`;
    ctx.fillText(ellipsize(ctx, i.punishment, 190), sealX + sealSize / 2, sealY + sealSize + 26);
  }
  if (i.restored) {
    ctx.textAlign = "left";
    ctx.fillStyle = "#9DB592";
    ctx.font = `700 21px "${FONT_TEXT}"`;
    ctx.fillText("RESTAURÉ", x + (i.executor ? 86 : 0), by + 62);
  }
  return png(canvas);
}
