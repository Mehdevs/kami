import { env } from "@kami/core";
import { readFileSync } from "node:fs";
import { AVATAR_PATH, PROFILE_BANNER_PATH } from "../src/ui/assets";

const dataUri = (path: string, mime: string) => `data:${mime};base64,${readFileSync(path).toString("base64")}`;

const res = await fetch("https://discord.com/api/v10/users/@me", {
  method: "PATCH",
  headers: { Authorization: `Bot ${env.discordToken}`, "Content-Type": "application/json" },
  body: JSON.stringify({ avatar: dataUri(AVATAR_PATH, "image/png"), banner: dataUri(PROFILE_BANNER_PATH, "image/jpeg") }),
});
const body = (await res.json().catch(() => ({}))) as { username?: string; message?: string };
console.log(res.ok ? `Profil de ${body.username} mis à jour (avatar + bannière).` : `Échec ${res.status} : ${body.message ?? ""}`);
