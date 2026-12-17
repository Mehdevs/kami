import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { ensureDataDirs, paths } from "../paths";
import * as schema from "./schema";

function open(file: string) {
  const sqlite = new Database(file);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
  sqlite.pragma("synchronous = NORMAL");
  return drizzle({ client: sqlite, schema });
}

export type Db = ReturnType<typeof open>;

const globalKey = Symbol.for("kami.db");
type GlobalWithDb = typeof globalThis & { [globalKey]?: Db };

export function getDb(): Db {
  const g = globalThis as GlobalWithDb;
  if (!g[globalKey]) {
    ensureDataDirs();
    g[globalKey] = open(paths.db);
  }
  return g[globalKey];
}

export function openDb(file: string): Db {
  return open(file);
}

export function runMigrations(db: Db = getDb()): void {
  migrate(db, { migrationsFolder: paths.migrations });
}

export function backupDatabase(target: string, db: Db = getDb()): Promise<unknown> {
  return db.$client.backup(target);
}
