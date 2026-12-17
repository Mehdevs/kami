import type { RolePerm } from "./db/schema/core";

export enum PermLevel {
  Public = 0,
  Mods = 1,
  Admin = 2,
  Owner = 3,
  BotOwner = 4,
  Creator = 5,
}

export const PERM_LABELS: Record<PermLevel, string> = {
  [PermLevel.Public]: "Public",
  [PermLevel.Mods]: "Mods",
  [PermLevel.Admin]: "Admin",
  [PermLevel.Owner]: "Owner (rôle)",
  [PermLevel.BotOwner]: "Owner du bot",
  [PermLevel.Creator]: "Créateur",
};

export interface PermInput {
  userId: string;
  isGuildOwner: boolean;
  creatorIds: readonly string[];
  botOwnerIds: ReadonlySet<string>;
  rolePerms: readonly RolePerm[];
}

const ROLE_PERM_LEVEL: Record<Exclude<RolePerm, "giveaway">, PermLevel> = {
  mods: PermLevel.Mods,
  admin: PermLevel.Admin,
  owner: PermLevel.Owner,
};

export function computeLevel(input: PermInput): PermLevel {
  if (input.creatorIds.includes(input.userId)) return PermLevel.Creator;
  if (input.isGuildOwner || input.botOwnerIds.has(input.userId)) return PermLevel.BotOwner;
  let level = PermLevel.Public;
  for (const perm of input.rolePerms) {
    if (perm === "giveaway") continue;
    level = Math.max(level, ROLE_PERM_LEVEL[perm]);
  }
  return level;
}

export function hasGiveawayPerm(level: PermLevel, rolePerms: readonly RolePerm[]): boolean {
  return level >= PermLevel.Owner || rolePerms.includes("giveaway");
}

export function canActOn(actorLevel: PermLevel, targetLevel: PermLevel): boolean {
  if (actorLevel === PermLevel.Creator) return true;
  return actorLevel > targetLevel;
}
