import { type Db, getDb, runMigrations } from "@kami/core/db";

const migratedKey = Symbol.for("kami.web.migrated");
type G = typeof globalThis & { [migratedKey]?: boolean };

export function ensureDb(): Db {
  const db = getDb();
  const g = globalThis as G;
  if (!g[migratedKey]) {
    runMigrations(db);
    g[migratedKey] = true;
  }
  return db;
}

export function db(): Db {
  return ensureDb();
}
