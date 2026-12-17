import { z } from "zod";
import { antiraidDescriptor, antiraidSettings } from "./antiraid";
import {
  autoreactSettings,
  communityDescriptors,
  countersSettings,
  invitesSettings,
  leaveSettings,
  levelsSettings,
  pfpSettings,
  soutienSettings,
  stickySettings,
  tempvocSettings,
  welcomeSettings,
} from "./community";
import { generalDescriptor, generalSettings } from "./general";
import { logsDescriptor, logsSettings } from "./logs";
import { moderationDescriptor, moderationSettings } from "./moderation";
import type { SectionDescriptor } from "./types";

export * from "./types";
export * from "./antiraid";
export * from "./community";
export * from "./general";
export * from "./logs";
export * from "./moderation";

export const sections = {
  general: generalSettings,
  logs: logsSettings,
  antiraid: antiraidSettings,
  moderation: moderationSettings,
  welcome: welcomeSettings,
  leave: leaveSettings,
  invites: invitesSettings,
  levels: levelsSettings,
  tempvoc: tempvocSettings,
  counters: countersSettings,
  soutien: soutienSettings,
  autoreact: autoreactSettings,
  sticky: stickySettings,
  pfp: pfpSettings,
} as const;

export type SectionId = keyof typeof sections;
export const SECTION_IDS = Object.keys(sections) as SectionId[];

export type GuildSettings = { [K in SectionId]: z.infer<(typeof sections)[K]> };

export const descriptors: SectionDescriptor[] = [
  generalDescriptor,
  logsDescriptor,
  antiraidDescriptor,
  moderationDescriptor,
  ...communityDescriptors,
];

export function isSectionId(value: string): value is SectionId {
  return value in sections;
}

export interface ParseIssue {
  section: SectionId;
  message: string;
}

export function parseSettings(raw: unknown, issues?: ParseIssue[]): GuildSettings {
  const source = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const out = {} as Record<SectionId, unknown>;
  for (const id of SECTION_IDS) {
    const schema = sections[id] as z.ZodType;
    const result = schema.safeParse(source[id] ?? {});
    if (result.success) out[id] = result.data;
    else {
      issues?.push({ section: id, message: z.prettifyError(result.error) });
      out[id] = schema.parse({});
    }
  }
  return out as GuildSettings;
}

export function validateSection<K extends SectionId>(id: K, value: unknown): z.infer<(typeof sections)[K]> {
  return (sections[id] as z.ZodType).parse(value) as z.infer<(typeof sections)[K]>;
}

export function defaultSettings(): GuildSettings {
  return parseSettings({});
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function deepMerge<T>(base: T, patch: unknown): T {
  if (!isPlainObject(base) || !isPlainObject(patch)) return (patch === undefined ? base : patch) as T;
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    out[key] = isPlainObject(out[key]) && isPlainObject(value) ? deepMerge(out[key], value) : value;
  }
  return out as T;
}

export function getPath(obj: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((acc, key) => (isPlainObject(acc) ? acc[key] : undefined), obj);
}

export function setPath<T>(obj: T, path: string, value: unknown): T {
  const keys = path.split(".");
  const patch: Record<string, unknown> = {};
  let cursor = patch;
  keys.forEach((key, i) => {
    if (i === keys.length - 1) cursor[key] = value;
    else cursor = cursor[key] = {} as Record<string, unknown>;
  });
  return deepMerge(obj, patch);
}
