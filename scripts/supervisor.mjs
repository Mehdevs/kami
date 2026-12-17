import { spawn, spawnSync } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
if (existsSync(join(root, ".env"))) process.loadEnvFile(join(root, ".env"));
const logDir = join(root, "data", "logs");
const pidFile = join(root, "data", "supervisor.pid");
const MAX_LOG_BYTES = 10 * 1024 * 1024;
mkdirSync(logDir, { recursive: true });

function alreadyRunning() {
  if (!existsSync(pidFile)) return false;
  const pid = Number(readFileSync(pidFile, "utf8"));
  try {
    process.kill(pid, 0);
    return pid !== process.pid;
  } catch {
    return false;
  }
}

if (alreadyRunning()) {
  console.error("Le superviseur Kami tourne déjà.");
  process.exit(1);
}
writeFileSync(pidFile, String(process.pid));

function logStream(name) {
  const file = join(logDir, `${name}.log`);
  if (existsSync(file) && statSync(file).size > MAX_LOG_BYTES) renameSync(file, `${file}.1`);
  return createWriteStream(file, { flags: "a" });
}

const nextBin = join(root, "node_modules", "next", "dist", "bin", "next");
const webDir = join(root, "apps", "web");

if (!existsSync(join(webDir, ".next", "BUILD_ID"))) {
  console.log("Build du dashboard (première exécution)…");
  const r = spawnSync(process.execPath, [nextBin, "build"], { cwd: webDir, stdio: "inherit" });
  if (r.status !== 0) {
    console.error("Le build du dashboard a échoué.");
    process.exit(1);
  }
}

const services = [
  { name: "bot", cwd: join(root, "apps", "bot"), args: ["--import", "tsx", "src/index.ts"] },
  { name: "web", cwd: webDir, args: [nextBin, "start", "-p", process.env.WEB_PORT ?? "3000", "-H", process.env.WEB_HOST ?? "127.0.0.1"] },
];

let stopping = false;
const children = new Map();

function start(service, attempt = 0) {
  if (stopping) return;
  const out = logStream(service.name);
  const startedAt = Date.now();
  const child = spawn(process.execPath, service.args, { cwd: service.cwd, env: { ...process.env, NODE_ENV: "production" }, windowsHide: true });
  children.set(service.name, child);
  const stamp = () => new Date().toISOString();
  out.write(`\n[${stamp()}] démarrage de ${service.name} (pid ${child.pid})\n`);
  child.stdout.pipe(out, { end: false });
  child.stderr.pipe(out, { end: false });
  child.on("exit", (code, signal) => {
    out.write(`[${stamp()}] ${service.name} arrêté (code ${code}, signal ${signal})\n`);
    out.end();
    children.delete(service.name);
    if (stopping) return;
    const healthy = Date.now() - startedAt > 60_000;
    const next = healthy ? 0 : attempt + 1;
    const delay = Math.min(60_000, 2_000 * 2 ** Math.min(next, 5));
    console.log(`${service.name} s'est arrêté, redémarrage dans ${delay / 1000} s`);
    setTimeout(() => start(service, next), delay);
  });
}

function stop() {
  if (stopping) return;
  stopping = true;
  for (const child of children.values()) child.kill();
  try {
    unlinkSync(pidFile);
  } catch {}
  setTimeout(() => process.exit(0), 3_000);
}

process.on("SIGINT", stop);
process.on("SIGTERM", stop);
process.on("SIGBREAK", stop);

for (const service of services) start(service);
console.log(`Kami supervisé (pid ${process.pid}). Logs : ${logDir}`);
