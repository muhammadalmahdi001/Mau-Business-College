import { createHash } from "node:crypto";
import { PoeError } from "../core/service";
import type { Actor } from "../core/types";
import type { Job, JobQueue, Store } from "./types";

const COL = "queue.jobs";
const KEYS = "queue.keys";

/** Exponential backoff with full jitter derived from the job id (deterministic, so retries are reproducible in tests and logs). */
export function backoffMs(
  attempt: number,
  jobId: string,
  baseMs = 30_000,
  maxMs = 3_600_000,
): number {
  const cap = Math.min(maxMs, baseMs * 2 ** Math.max(0, attempt - 1));
  const h =
    parseInt(createHash("sha256").update(`${jobId}:${attempt}`).digest("hex").slice(0, 8), 16) /
    0xffffffff;
  return Math.round(cap * (0.5 + h / 2));
}

/**
 * Durable job queue on the store. Claiming is exclusive and leased: a worker that dies leaves a lease that `reapExpired`
 * releases, so the job is retried rather than lost. `key` makes enqueue idempotent (the same key returns the same job).
 */
export class StoreJobQueue implements JobQueue {
  constructor(
    private store: Store,
    private now: () => Date,
    private defaults = { maxAttempts: 5, leaseMs: 60_000, baseBackoffMs: 30_000 },
  ) {}

  private iso(): string {
    return this.now().toISOString();
  }
  private save(j: Job): Job {
    j.updatedAt = this.iso();
    this.store.put(COL, j.id, j);
    return j;
  }
  private load(id: string): Job {
    const j = this.store.get<Job>(COL, id);
    if (!j) throw new PoeError("NOT_FOUND", `job ${id} not found`, 404);
    return j;
  }

  enqueue<I>(spec: {
    type: string;
    input: I;
    actor?: Actor;
    key?: string;
    priority?: number;
    runAt?: string;
    maxAttempts?: number;
  }): Job<I> {
    return this.store.transaction((tx) => {
      if (spec.key) {
        const existing = tx.get<{ jobId: string }>(KEYS, spec.key);
        if (existing) {
          const j = tx.get<Job<I>>(COL, existing.jobId);
          if (j) return j;
        }
      }
      const id = `J${String(tx.nextSeq("queue.seq")).padStart(9, "0")}`;
      const at = this.iso();
      const job: Job<I> = {
        id,
        type: spec.type,
        input: spec.input,
        actor: spec.actor ?? { id: "system:automation", roles: ["system_admin"] },
        key: spec.key,
        priority: spec.priority ?? 5,
        status: "queued",
        attempts: 0,
        maxAttempts: spec.maxAttempts ?? this.defaults.maxAttempts,
        runAt: spec.runAt ?? at,
        createdAt: at,
        updatedAt: at,
        history: [{ at, event: "enqueued" }],
      };
      tx.put(COL, id, job);
      if (spec.key) tx.put(KEYS, spec.key, { jobId: id });
      return job;
    });
  }

  claim(workerId: string, types?: string[], leaseMs = this.defaults.leaseMs): Job | null {
    const nowIso = this.iso();
    const due = this.store.list<Job>(
      COL,
      (j) => j.status === "queued" && j.runAt <= nowIso && (!types || types.includes(j.type)),
    );
    if (!due.length) return null;
    due.sort(
      (a, b) =>
        a.doc.priority - b.doc.priority ||
        a.doc.runAt.localeCompare(b.doc.runAt) ||
        a.id.localeCompare(b.id),
    );
    const pick = due[0];
    const j = pick.doc;
    j.status = "running";
    j.attempts++;
    j.workerId = workerId;
    j.leaseUntil = new Date(this.now().getTime() + leaseMs).toISOString();
    j.history.push({ at: nowIso, event: "claimed", note: workerId });
    this.store.put(COL, j.id, { ...j, updatedAt: nowIso }, { ifVersion: pick.version }); // loses cleanly if another claimer got there first
    return this.load(j.id);
  }

  complete(id: string, result?: unknown): Job {
    const j = this.load(id);
    if (j.status !== "running")
      throw new PoeError("CONFLICT", `job ${id} is ${j.status}, not running`, 409);
    j.status = "done";
    j.result = result;
    j.leaseUntil = undefined;
    j.history.push({ at: this.iso(), event: "done" });
    return this.save(j);
  }

  fail(id: string, err: { message: string; transient: boolean }): Job {
    const j = this.load(id);
    if (j.status !== "running")
      throw new PoeError("CONFLICT", `job ${id} is ${j.status}, not running`, 409);
    const at = this.iso();
    j.lastError = { message: err.message.slice(0, 500), at, transient: err.transient };
    j.leaseUntil = undefined;
    if (!err.transient || j.attempts >= j.maxAttempts) {
      j.status = "dead";
      j.history.push({
        at,
        event: "dead",
        note: err.transient ? "attempts exhausted" : "permanent failure",
      });
    } else {
      j.status = "queued";
      j.runAt = new Date(
        this.now().getTime() + backoffMs(j.attempts, j.id, this.defaults.baseBackoffMs),
      ).toISOString();
      j.history.push({ at, event: "retry_scheduled", note: j.runAt });
    }
    return this.save(j);
  }

  heartbeat(id: string, extraMs = this.defaults.leaseMs): Job {
    const j = this.load(id);
    if (j.status !== "running") throw new PoeError("CONFLICT", `job ${id} is not running`, 409);
    j.leaseUntil = new Date(this.now().getTime() + extraMs).toISOString();
    return this.save(j);
  }

  reapExpired(): number {
    const nowIso = this.iso();
    let n = 0;
    for (const { doc: j } of this.store.list<Job>(
      COL,
      (x) => x.status === "running" && !!x.leaseUntil && x.leaseUntil < nowIso,
    )) {
      j.leaseUntil = undefined;
      if (j.attempts >= j.maxAttempts) {
        j.status = "dead";
        j.lastError = { message: "lease expired on final attempt", at: nowIso, transient: true };
        j.history.push({ at: nowIso, event: "dead", note: "lease expired" });
      } else {
        j.status = "queued";
        j.runAt = nowIso;
        j.history.push({ at: nowIso, event: "lease_expired_requeued" });
      }
      this.save(j);
      n++;
    }
    return n;
  }

  get(id: string): Job | null {
    return this.store.get<Job>(COL, id);
  }

  stats() {
    const c = { queued: 0, running: 0, done: 0, failed: 0, dead: 0 };
    let oldest: string | null = null;
    for (const { doc: j } of this.store.list<Job>(COL)) {
      c[j.status]++;
      if (j.status === "queued" && (!oldest || j.createdAt < oldest)) oldest = j.createdAt;
    }
    return {
      ...c,
      oldestQueuedAgeSec: oldest
        ? Math.max(0, Math.round((this.now().getTime() - Date.parse(oldest)) / 1000))
        : null,
    };
  }

  redrive(id: string): Job {
    const j = this.load(id);
    if (j.status !== "dead")
      throw new PoeError("CONFLICT", `only dead jobs can be re-driven (job is ${j.status})`, 409);
    j.status = "queued";
    j.attempts = 0;
    j.runAt = this.iso();
    j.lastError = undefined;
    j.history.push({ at: this.iso(), event: "redriven" });
    return this.save(j);
  }
}
