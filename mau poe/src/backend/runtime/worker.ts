import { PoeError } from "../core/service";
import type { Runtime } from "./types";

/** Permanent failures are the caller's fault (validation, permission, unknown service); everything else is retried with backoff. */
export function isTransient(e: unknown): boolean {
  if (e instanceof PoeError)
    return e.status >= 500 || e.status === 409 || e.status === 429 || e.status === 408;
  return true; // unknown exceptions (I/O, programming faults) are retried a bounded number of times, then dead-lettered
}

export interface WorkerStats {
  processed: number;
  failed: number;
  dead: number;
  reaped: number;
}

/** A handler for a non-service job type (`webhook.deliver`, `platform.retention`...). It receives the job and may throw to retry. */
export type JobHandler = (job: import("./types").Job, rt: Runtime) => Promise<unknown> | unknown;

/** Executes queued jobs. `service:<CODE>` jobs call that service with the job's recorded actor and input. */
export class Worker {
  readonly id: string;
  private handlers = new Map<string, JobHandler>();
  constructor(
    private rt: Runtime,
    id = `worker-${process.pid}`,
    private types?: string[],
  ) {
    this.id = id;
  }

  /** Registers the code that runs jobs of `type`. A second registration for the same type replaces the first (so a module can be reloaded in tests). */
  register(type: string, handler: JobHandler): void {
    this.handlers.set(type, handler);
  }
  handles(type: string): boolean {
    return this.handlers.has(type) || type.startsWith("service:") || type === "bus.drain";
  }

  async runOnce(): Promise<boolean> {
    const job = this.rt.queue.claim(this.id, this.types);
    if (!job) return false;
    try {
      let result: unknown;
      if (job.type.startsWith("service:"))
        result = await this.rt.call(job.type.slice(8), job.input, job.actor);
      else if (job.type === "bus.drain") result = { delivered: await this.rt.bus.drain() };
      else if (this.handlers.has(job.type))
        result = await this.handlers.get(job.type)!(job, this.rt);
      else throw new PoeError("UNKNOWN_JOB", `no handler for job type '${job.type}'`, 400);
      this.rt.queue.complete(job.id, summarise(result));
    } catch (e: any) {
      const transient = isTransient(e);
      const after = this.rt.queue.fail(job.id, { message: String(e?.message ?? e), transient });
      if (after.status === "dead")
        this.rt.bus.publish("job.dead", {
          jobId: job.id,
          type: job.type,
          error: after.lastError?.message,
          attempts: after.attempts,
        });
    }
    return true;
  }

  /** Runs until the queue has nothing due. Returns what happened (used by the server loop and by deterministic tests). */
  async drain(maxJobs = 1000): Promise<WorkerStats> {
    const s: WorkerStats = {
      processed: 0,
      failed: 0,
      dead: 0,
      reaped: this.rt.queue.reapExpired(),
    };
    while (s.processed < maxJobs && (await this.runOnce())) s.processed++;
    const q = this.rt.queue.stats();
    s.dead = q.dead;
    s.failed = q.failed;
    return s;
  }
}

/** Keeps job results small: the queue is a work log, not a data store. */
function summarise(r: unknown): unknown {
  const s = JSON.stringify(r ?? null);
  if (s.length <= 4000) return r ?? null;
  return { truncated: true, bytes: s.length, preview: s.slice(0, 500) };
}
