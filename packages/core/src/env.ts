import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

function findRoot(start: string): string {
  let dir = resolve(start);
  for (;;) {
    const pkg = join(dir, "package.json");
    if (existsSync(pkg)) {
      try {
        if (JSON.parse(readFileSync(pkg, "utf8")).name === "kami") return dir;
      } catch {}
    }
    const parent = dirname(dir);
    if (parent === dir) return resolve(start);
    dir = parent;
  }
}

export const ROOT_DIR = process.env.KAMI_ROOT ?? findRoot(process.cwd());

let loaded = false;
function loadEnv() {
  if (loaded) return;
  loaded = true;
  const file = join(ROOT_DIR, ".env");
  if (existsSync(file)) process.loadEnvFile(file);
}
loadEnv();

function list(value: string | undefined): string[] {
  return (value ?? "").split(",").map((s) => s.trim()).filter(Boolean);
}

export const env = {
  get discordToken() { return process.env.DISCORD_TOKEN ?? ""; },
  get clientId() { return process.env.DISCORD_CLIENT_ID ?? ""; },
  get clientSecret() { return process.env.DISCORD_CLIENT_SECRET ?? ""; },
  get creatorIds() { return list(process.env.CREATOR_IDS); },
  get devGuildIds() { return list(process.env.DEV_GUILD_IDS); },
  get publicUrl() { return (process.env.PUBLIC_URL ?? "http://localhost:3000").replace(/\/+$/, ""); },
  get sessionSecret() { return process.env.SESSION_SECRET ?? ""; },
  get internalApiSecret() { return process.env.INTERNAL_API_SECRET ?? ""; },
  get internalApiPort() { return Number(process.env.INTERNAL_API_PORT ?? 3101); },
  get dataDir() { return resolve(ROOT_DIR, process.env.DATA_DIR ?? "./data"); },
  get logLevel() { return process.env.LOG_LEVEL ?? "info"; },
};

export function requireEnv(keys: (keyof typeof env)[]): void {
  const missing = keys.filter((k) => {
    const v = env[k];
    return Array.isArray(v) ? v.length === 0 : !v;
  });
  if (missing.length) throw new Error(`Variables .env manquantes : ${missing.join(", ")}`);
}
