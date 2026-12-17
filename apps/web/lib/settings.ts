import { guildSettings } from "@kami/core/db";
import { type GuildSettings, parseSettings, type SectionId, sections } from "@kami/core/settings";
import { eq } from "drizzle-orm";
import type { z } from "zod";
import { db } from "./db";

export function readSettings(guildId: string): GuildSettings {
  const row = db().select().from(guildSettings).where(eq(guildSettings.guildId, guildId)).get();
  return parseSettings(row?.settings ?? {});
}

export function safeSection(id: SectionId, value: unknown): ReturnType<z.ZodType["safeParse"]> {
  return (sections[id] as z.ZodType).safeParse(value);
}

export function writeSection(guildId: string, id: SectionId, value: unknown): GuildSettings {
  const parsed = (sections[id] as z.ZodType).parse(value);
  const next = { ...readSettings(guildId), [id]: parsed } as GuildSettings;
  const now = Date.now();
  const payload = next as unknown as Record<string, unknown>;
  db()
    .insert(guildSettings)
    .values({ guildId, settings: payload, updatedAt: now })
    .onConflictDoUpdate({ target: guildSettings.guildId, set: { settings: payload, updatedAt: now } })
    .run();
  return next;
}
