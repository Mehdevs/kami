import type { Guild, GuildMember } from "discord.js";
import type { Kami } from "../../framework/kami";
import { canManageMember, errorMessage } from "../../framework/util";
import { conf, report, windows } from "./common";

const raidmodeSince = new Map<string, number>();

export function setRaidmode(kami: Kami, guild: Guild, enabled: boolean): void {
  kami.settings.patch(guild.id, "antiraid", { raidmode: enabled });
  if (enabled) raidmodeSince.set(guild.id, Date.now());
  else raidmodeSince.delete(guild.id);
}

async function applyJoinAction(member: GuildMember, action: "kick" | "ban" | "timeout", reason: string): Promise<string> {
  if (!canManageMember(member)) return "Impossible (hiérarchie)";
  try {
    if (action === "ban") await member.ban({ reason });
    else if (action === "kick") await member.kick(reason);
    else await member.timeout(24 * 3_600_000, reason);
    return action === "ban" ? "Bannissement" : action === "kick" ? "Expulsion" : "Exclusion temporaire 24 h";
  } catch (err) {
    return `Échec : ${errorMessage(err).slice(0, 120)}`;
  }
}

export async function onJoin(kami: Kami, member: GuildMember): Promise<void> {
  if (member.user.bot) return;
  const guild = member.guild;
  if (kami.perms.isBotOwner(member.id) || kami.perms.isWhitelisted(guild.id, member.id)) return;
  const s = conf(kami, guild.id);

  if (s.raidmode) {
    const result = await applyJoinAction(member, s.raidmodeAction, "Fucord : mode raid actif");
    await kami.logger.log({
      guildId: guild.id,
      category: "raid",
      event: "raidmode_join",
      summary: `Mode raid : ${member.user.tag} (\`${member.id}\`) → ${result}`,
      targetId: member.id,
      silent: true,
    });
    return;
  }

  const ageHours = (Date.now() - member.user.createdTimestamp) / 3_600_000;
  if (s.minAccountAgeHours > 0 && ageHours < s.minAccountAgeHours) {
    const result = await applyJoinAction(member, s.minAccountAgeAction, `Fucord : compte trop récent (< ${s.minAccountAgeHours} h)`);
    await report(kami, {
      guild,
      module: "createlimit",
      executorId: null,
      targetId: member.id,
      action: `Compte de ${member.user.tag} créé il y a ${Math.floor(ageHours)} h (minimum ${s.minAccountAgeHours} h)`,
      punishment: result,
    });
    return;
  }

  const m = s.modules.antijoin;
  if (!m.enabled) return;
  const key = `${guild.id}:antijoin:all`;
  const n = windows.hit(key, m.windowSec * 1000, 1, member.id);
  if (n < m.limit) return;
  const refs = windows.refs(key);
  windows.reset(key);
  setRaidmode(kami, guild, true);
  let handled = 0;
  for (const id of refs) {
    const joiner = guild.members.cache.get(id);
    if (!joiner || kami.perms.isWhitelisted(guild.id, id)) continue;
    if (!(await applyJoinAction(joiner, s.raidmodeAction, "Fucord : arrivée massive (raid)")).startsWith("Échec")) handled++;
  }
  await report(kami, {
    guild,
    module: "antijoin",
    executorId: null,
    action: `${n} arrivées en ${m.windowSec} s : **mode raid activé**${s.raidmodeAutoDisableMin ? ` (désactivation auto dans ${s.raidmodeAutoDisableMin} min)` : ""}. Désactive-le avec \`raidmode off\`.`,
    punishment: `${s.raidmodeAction} appliqué à ${handled}/${refs.length} arrivant(s)`,
  });
}

export async function raidmodeAutoDisable(kami: Kami): Promise<void> {
  for (const guild of kami.client.guilds.cache.values()) {
    const s = conf(kami, guild.id);
    if (!s.raidmode) {
      raidmodeSince.delete(guild.id);
      continue;
    }
    if (!s.raidmodeAutoDisableMin) continue;
    const since = raidmodeSince.get(guild.id);
    if (since === undefined) {
      raidmodeSince.set(guild.id, Date.now());
      continue;
    }
    if (Date.now() - since < s.raidmodeAutoDisableMin * 60_000) continue;
    setRaidmode(kami, guild, false);
    await kami.logger.log({ guildId: guild.id, category: "raid", event: "raidmode_off", summary: `Mode raid désactivé automatiquement après ${s.raidmodeAutoDisableMin} min.` });
  }
}
