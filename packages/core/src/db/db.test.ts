import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { eq } from "drizzle-orm";
import { openDb, runMigrations } from "./client";
import { guildSettings } from "./schema";

test("les migrations s'appliquent sur une base vide et sont idempotentes", () => {
  const dir = mkdtempSync(join(tmpdir(), "kami-db-"));
  const db = openDb(join(dir, "test.db"));
  try {
    runMigrations(db);
    runMigrations(db);
    db.insert(guildSettings).values({ guildId: "123", settings: { general: { prefix: "!" } } }).run();
    const row = db.select().from(guildSettings).where(eq(guildSettings.guildId, "123")).get();
    assert.deepEqual(row?.settings, { general: { prefix: "!" } });
  } finally {
    db.$client.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
