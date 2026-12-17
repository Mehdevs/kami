import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { env, ROOT_DIR } from "./env";

export const paths = {
  get root() { return ROOT_DIR; },
  get data() { return env.dataDir; },
  get db() { return join(env.dataDir, "kami.db"); },
  get attachments() { return join(env.dataDir, "attachments"); },
  get backups() { return join(env.dataDir, "backups"); },
  get dbBackups() { return join(env.dataDir, "db-backups"); },
  get exports() { return join(env.dataDir, "exports"); },
  get migrations() { return join(ROOT_DIR, "packages", "core", "drizzle"); },
};

export function ensureDataDirs(): void {
  for (const dir of [paths.data, paths.attachments, paths.backups, paths.dbBackups, paths.exports]) {
    mkdirSync(dir, { recursive: true });
  }
}
