import type { Db } from "@kami/core/db";
import { guildSettings } from "@kami/core/db";
import {
  deepMerge,
  type GuildSettings,
  parseSettings,
  type ParseIssue,
  type SectionId,
  validateSection,
} from "@kami/core/settings";
import { eq } from "drizzle-orm";
import type { Logger } from "../logger";
import type { EventBus } from "./events";

export class SettingsService {
  private cache = new Map<string, GuildSettings>();

  constructor(
    private db: Db,
    private bus: EventBus,
    private log: Logger,
  ) {}

  get(guildId: string): GuildSettings {
    const cached = this.cache.get(guildId);
    if (cached) return cached;
    const row = this.db.select().from(guildSettings).where(eq(guildSettings.guildId, guildId)).get();
    const issues: ParseIssue[] = [];
    const parsed = parseSettings(row?.settings ?? {}, issues);
    for (const issue of issues) this.log.warn({ guildId, ...issue }, "Section de réglages invalide, valeurs par défaut utilisées");
    this.cache.set(guildId, parsed);
    return parsed;
  }

  section<K extends SectionId>(guildId: string, id: K): GuildSettings[K] {
    return this.get(guildId)[id];
  }

  /** Remplace une section entière (validée). */
  set<K extends SectionId>(guildId: string, id: K, value: unknown): GuildSettings[K] {
    const validated = validateSection(id, value) as GuildSettings[K];
    const next = { ...this.get(guildId), [id]: validated } as GuildSettings;
    this.persist(guildId, next);
    return validated;
  }

  /** Fusionne un patch partiel dans une section (validée). */
  patch<K extends SectionId>(guildId: string, id: K, patch: Partial<GuildSettings[K]> | Record<string, unknown>): GuildSettings[K] {
    return this.set(guildId, id, deepMerge(this.section(guildId, id), patch));
  }

  invalidate(guildId?: string): void {
    if (guildId) this.cache.delete(guildId);
    else this.cache.clear();
    this.bus.emit("settings", guildId ?? "*");
  }

  private persist(guildId: string, value: GuildSettings): void {
    const now = Date.now();
    this.db
      .insert(guildSettings)
      .values({ guildId, settings: value as unknown as Record<string, unknown>, updatedAt: now })
      .onConflictDoUpdate({ target: guildSettings.guildId, set: { settings: value as unknown as Record<string, unknown>, updatedAt: now } })
      .run();
    this.cache.set(guildId, value);
    this.bus.emit("settings", guildId);
  }
}
