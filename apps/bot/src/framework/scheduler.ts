import type { Logger } from "../logger";

interface Job {
  name: string;
  intervalMs: number;
  fn: () => Promise<unknown> | unknown;
  runOnStart: boolean;
  running: boolean;
  timer?: NodeJS.Timeout;
}

export class Scheduler {
  private jobs = new Map<string, Job>();
  private started = false;

  constructor(private log: Logger) {}

  /** Exécute `fn` toutes les `intervalMs` ms, après le login du bot. Jamais deux exécutions simultanées du même job. */
  every(name: string, intervalMs: number, fn: () => Promise<unknown> | unknown, options: { runOnStart?: boolean } = {}): void {
    if (this.jobs.has(name)) throw new Error(`Job déjà enregistré : ${name}`);
    const job: Job = { name, intervalMs, fn, runOnStart: options.runOnStart ?? false, running: false };
    this.jobs.set(name, job);
    if (this.started) this.arm(job);
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    for (const job of this.jobs.values()) this.arm(job);
  }

  stop(): void {
    for (const job of this.jobs.values()) if (job.timer) clearInterval(job.timer);
    this.started = false;
  }

  private arm(job: Job): void {
    job.timer = setInterval(() => void this.run(job), job.intervalMs);
    if (job.runOnStart) void this.run(job);
  }

  private async run(job: Job): Promise<void> {
    if (job.running) return;
    job.running = true;
    try {
      await job.fn();
    } catch (err) {
      this.log.error({ err, job: job.name }, "Échec d'une tâche planifiée");
    } finally {
      job.running = false;
    }
  }
}
