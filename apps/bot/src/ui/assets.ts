import { AttachmentBuilder } from "discord.js";
import { existsSync } from "node:fs";
import { join } from "node:path";

export const ART = ["hub", "raid", "welcome", "card", "banner"] as const;
export type ArtName = (typeof ART)[number];

const ART_DIR = join(process.cwd(), "assets", "art");

export function artPath(name: ArtName): string {
  return join(ART_DIR, `${name}.jpg`);
}

/** Pièces jointes d'une illustration + son URL `attachment://` ; vide si l'illustration n'est pas installée. */
export function art(name: ArtName): { files: AttachmentBuilder[]; url: string | undefined } {
  if (!hasArt(name)) return { files: [], url: undefined };
  const fileName = `kami-${name}.jpg`;
  return { files: [new AttachmentBuilder(artPath(name), { name: fileName })], url: `attachment://${fileName}` };
}

export function hasArt(name: ArtName): boolean {
  return existsSync(artPath(name));
}

export const AVATAR_PATH = join(process.cwd(), "assets", "art", "avatar.png");
export const PROFILE_BANNER_PATH = join(process.cwd(), "assets", "art", "profile-banner.jpg");
