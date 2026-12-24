import { PALETTE } from "../ui/theme";
import {
  brushBar,
  compact,
  drawAvatar,
  drawCover,
  ellipsize,
  FONT_DISPLAY,
  FONT_TEXT,
  fitFont,
  hanko,
  loadArt,
  loadAvatar,
  newCanvas,
  paper,
  png,
} from "./core";

export interface RankCardInput {
  avatarUrl: string | null;
  displayName: string;
  username: string;
  level: number;
  xpInLevel: number;
  xpForNext: number;
  totalXp: number;
  rank: number | null;
  messages: number;
  voiceMinutes: number;
}

/** Carte de rang 1200×400 : avatar, nom, sceau de niveau, barre de progression au pinceau. */
export async function rankCard(i: RankCardInput): Promise<Buffer> {
  const W = 1200;
  const H = 400;
  const { canvas, ctx } = newCanvas(W, H);
  await paper(ctx, W, H, "card", 0.1);

  drawAvatar(ctx, await loadAvatar(i.avatarUrl), 190, 200, 118);

  ctx.textAlign = "left";
  ctx.fillStyle = PALETTE.vermillion;
  ctx.font = `700 26px "${FONT_TEXT}"`;
  ctx.fillText(i.rank ? `RANG #${i.rank}` : "SANS RANG", 360, 108);

  ctx.fillStyle = PALETTE.ink;
  ctx.font = fitFont(ctx, i.displayName, 560, FONT_DISPLAY, 64, 30, "800");
  ctx.fillText(ellipsize(ctx, i.displayName, 560), 356, 178);
  ctx.fillStyle = PALETTE.stone;
  ctx.font = `500 26px "${FONT_TEXT}"`;
  ctx.fillText(`@${i.username}`, 360, 218);

  hanko(ctx, 968, 44, 150, String(i.level), PALETTE.vermillion, "NIVEAU");

  const ratio = i.xpForNext > 0 ? i.xpInLevel / i.xpForNext : 0;
  ctx.textAlign = "right";
  ctx.fillStyle = PALETTE.ink;
  ctx.font = `700 24px "${FONT_TEXT}"`;
  ctx.fillText(`${compact(i.xpInLevel)} / ${compact(i.xpForNext)} XP`, 1120, 256);
  brushBar(ctx, 360, 270, 760, 30, ratio);
  ctx.textAlign = "left";
  ctx.fillStyle = PALETTE.inkSoft;
  ctx.font = `500 24px "${FONT_TEXT}"`;
  const hours = Math.floor(i.voiceMinutes / 60);
  const voice = hours ? `${hours} h ${i.voiceMinutes % 60} min` : `${i.voiceMinutes} min`;
  ctx.fillText(`${compact(i.messages)} messages   ·   ${voice} en vocal   ·   ${compact(i.totalXp)} XP au total`, 360, 345);
  return png(canvas);
}

export interface WelcomeCardInput {
  avatarUrl: string | null;
  displayName: string;
  guildName: string;
  memberCount: number;
  kind: "welcome" | "leave";
}

/** Carte de bienvenue / départ 1200×500 sur fond de cerisier. */
export async function welcomeCard(i: WelcomeCardInput): Promise<Buffer> {
  const W = 1200;
  const H = 500;
  const { canvas, ctx } = newCanvas(W, H);
  drawCover(ctx, await loadArt("welcome"), 0, 0, W, H, 0.5, 0.45);
  ctx.fillStyle = "rgba(242,235,221,0.12)";
  ctx.fillRect(0, 0, W, H);
  const veil = ctx.createLinearGradient(400, 0, 1180, 0);
  veil.addColorStop(0, "rgba(242,235,221,0.88)");
  veil.addColorStop(0.75, "rgba(242,235,221,0.7)");
  veil.addColorStop(1, "rgba(242,235,221,0)");
  ctx.fillStyle = veil;
  ctx.fillRect(400, 95, 780, 330);

  drawAvatar(ctx, await loadAvatar(i.avatarUrl), 250, 250, 140, i.kind === "welcome" ? PALETTE.vermillion : PALETTE.stone);

  const x = 450;
  ctx.textAlign = "left";
  ctx.fillStyle = i.kind === "welcome" ? PALETTE.vermillion : PALETTE.stone;
  ctx.font = `800 40px "${FONT_DISPLAY}"`;
  ctx.fillText(i.kind === "welcome" ? "ようこそ" : "さようなら", x, 150);

  ctx.fillStyle = PALETTE.ink;
  ctx.font = fitFont(ctx, i.displayName, 680, FONT_DISPLAY, 76, 34, "800");
  ctx.fillText(ellipsize(ctx, i.displayName, 680), x - 4, 240);

  ctx.fillStyle = PALETTE.inkSoft;
  ctx.font = `500 32px "${FONT_TEXT}"`;
  ctx.fillText(ellipsize(ctx, i.kind === "welcome" ? `Bienvenue sur ${i.guildName}` : `A quitté ${i.guildName}`, 680), x, 300);

  ctx.fillStyle = PALETTE.vermillion;
  ctx.fillRect(x, 336, 64, 4);
  ctx.fillStyle = PALETTE.ink;
  ctx.font = `700 28px "${FONT_TEXT}"`;
  ctx.fillText(i.kind === "welcome" ? `${i.memberCount.toLocaleString("fr-FR")}e membre du serveur` : `${i.memberCount.toLocaleString("fr-FR")} membres restants`, x, 388);
  return png(canvas);
}
