import { type Guild, PermissionFlagsBits, type TextChannel } from "discord.js";
import type { Kami } from "../../framework/kami";
import { detect } from "./setup";

export { chunkText } from "../../framework/util";

/** Salon où annoncer l'arrivée du bot : salon de gestion détecté, puis salon système, puis premier salon accessible. */
export function findSendable(guild: Guild, kami: Kami): TextChannel | null {
  const me = guild.members.me;
  if (!me) return null;
  const canSend = (c: unknown): c is TextChannel =>
    !!c &&
    typeof c === "object" &&
    "isTextBased" in c &&
    (c as TextChannel).isTextBased() &&
    "send" in (c as object) &&
    me.permissionsIn(c as TextChannel).has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks]);
  const staffId = detect(guild).channels.staff?.id;
  const candidates = [staffId ? guild.channels.cache.get(staffId) : null, guild.systemChannel, ...guild.channels.cache.values()];
  return (candidates.find(canSend) as TextChannel | undefined) ?? null;
}
