// Job manager. Training and analysis jobs run in a pool of worker threads (or inline when the pool size is 0). It
// provides a priority queue with per-learner running and queued limits, live progress / metric / event streaming to
// the hub, cooperative cancellation through a shared flag with hard termination after a grace period, wall-clock
// timeouts, crash recovery (a dead worker fails its job and is replaced), persistence of job records and results,
// automatic experiment-run tracking, model registration and dataset / artifact creation from task results.
import { Worker } from "node:worker_threads";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { shortId } from "./codec.mjs";
import { Frame } from "./dataset.mjs";
import { TASKS, executeJob } from "./worker.mjs";
import { HttpError } from "../_common/http.mjs";

const WORKER_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), "worker.mjs");
const TERMINAL = new Set(["succeeded", "failed", "cancelled", "timeout", "interrupted"]);

export const jobTypes = () =>
  Object.entries(TASKS).map(([type, t]) => ({ type, description: t.description }));

export class JobManager {
  constructor({ cfg, store, audit, hub, tracker, registry, datasets }) {
    Object.assign(this, { cfg, store, audit, hub, tracker, registry, datasets });
    this.queue = [];
    this.jobs = new Map();
    this.slots = [];
    this.closed = false;
    this.stats = {
      submitted: 0,
      succeeded: 0,
      failed: 0,
      cancelled: 0,
      timeout: 0,
      waitMs: 0,
      runMs: 0,
    };
    this.recover();
    for (let i = 0; i < cfg.workers; i++) this.slots.push(this.makeSlot(i));
  }

  recover() {
    for (const uid of this.store.users()) {
      const coll = this.store.coll(uid, "jobs");
      for (const rec of coll.list()) {
        if (rec.status === "running" || rec.status === "queued") {
          const { id, ...rest } = rec;
          rest.status = "interrupted";
          rest.error = { message: "The service restarted while this job was waiting or running." };
          rest.endedAt = new Date().toISOString();
          coll.put(id, rest);
          if (rest.runId) {
            try {
              this.tracker.finishRun(uid, rest.runId, "interrupted", { error: rest.error.message });
            } catch {
              /* run already gone */
            }
          }
        }
      }
    }
  }

  makeSlot(index) {
    const slot = {
      index,
      worker: null,
      job: null,
      ready: false,
      flag: null,
      busySince: 0,
      restarts: 0,
    };
    this.spawn(slot);
    return slot;
  }

  spawn(slot) {
    if (this.closed) return;
    slot.flag = new Int32Array(new SharedArrayBuffer(4));
    const worker = new Worker(WORKER_FILE, {
      workerData: { ailabWorker: true, flag: slot.flag.buffer },
      resourceLimits: { maxOldGenerationSizeMb: this.cfg.workerHeapMb, stackSizeMb: 8 },
      env: {},
    });
    slot.worker = worker;
    slot.ready = false;
    worker.on("message", (m) => this.onMessage(slot, m));
    worker.on("error", (err) => this.onWorkerDeath(slot, worker, err));
    worker.on("exit", (code) => {
      if (slot.worker === worker)
        this.onWorkerDeath(
          slot,
          worker,
          code === 0 ? null : new Error(`worker exited with code ${code}`),
        );
    });
  }

  onWorkerDeath(slot, worker, err) {
    if (slot.worker !== worker) return;
    const job = slot.job;
    slot.job = null;
    slot.worker = null;
    slot.ready = false;
    if (job && !TERMINAL.has(job.status)) {
      const oom = /heap|memory|ERR_WORKER_OUT_OF_MEMORY/i.test(String(err?.message || err));
      this.finish(job, job.cancelRequested ? "cancelled" : job.timedOut ? "timeout" : "failed", {
        error: job.cancelRequested
          ? { message: "Cancelled." }
          : job.timedOut
            ? { message: `The job exceeded its ${job.limits.jobTimeoutSec}s time limit.` }
            : {
                message: oom
                  ? "The job ran out of memory. Use fewer rows or a smaller model."
                  : `The worker crashed: ${err?.message || "unknown error"}`,
              },
      });
    }
    slot.restarts++;
    setTimeout(
      () => {
        if (!this.closed) {
          this.spawn(slot);
        }
      },
      Math.min(5000, 100 * slot.restarts),
    );
  }

  jobsColl(uid) {
    return this.store.coll(uid, "jobs");
  }
  resultsColl(uid) {
    return this.store.coll(uid, "job-results", { gz: true });
  }

  persist(job) {
    const { spec, log, ...pub } = job.public();
    this.jobsColl(job.userId).put(job.id, {
      ...pub,
      spec: job.specStored,
      log: job.logLines.slice(-60),
    });
  }

  submit(
    user,
    limits,
    {
      type,
      spec = {},
      priority = 0,
      experiment = null,
      runName = null,
      track = true,
      register = null,
    },
  ) {
    if (this.closed) throw new HttpError(503, "The service is shutting down");
    if (!TASKS[type])
      throw new HttpError(400, `Unknown job type "${type}"`, { available: Object.keys(TASKS) });
    if (type === "notebook" && !this.cfg.notebook)
      throw new HttpError(403, "Notebook cells are disabled on this server");
    const mine = [...this.jobs.values()].filter(
      (j) => j.userId === user.id && !TERMINAL.has(j.status),
    );
    if (mine.filter((j) => j.status === "queued").length >= limits.maxQueued)
      throw new HttpError(
        429,
        `You already have ${limits.maxQueued} jobs waiting; wait for some to finish or cancel them.`,
      );
    if (this.queue.length >= this.cfg.maxQueueTotal)
      throw new HttpError(503, "The job queue is full; try again shortly");
    const specText = JSON.stringify(spec);
    if (specText.length > 400000) throw new HttpError(413, "The job specification is too large");
    const job = new Job({
      id: `job_${shortId(5)}`,
      userId: user.id,
      role: user.role,
      type,
      spec,
      priority: Math.max(-5, Math.min(5, Number(priority) || 0)),
      limits,
      register,
      track,
    });
    job.specStored =
      specText.length > 20000
        ? { note: "specification omitted (too large)", bytes: specText.length }
        : spec;
    if (track && type !== "notebook") {
      try {
        const exp = this.tracker.ensureExperiment(user, limits, experiment || `${type}`);
        const run = this.tracker.startRun(user, {
          experimentId: exp.id,
          name: runName,
          params: flattenParams(type, spec),
          jobId: job.id,
          datasetId: spec.datasetId || null,
          task: spec.task || null,
          algorithm: spec.algorithm || null,
          source: { jobType: type },
        });
        job.runId = run.id;
        job.experimentId = exp.id;
      } catch (e) {
        if (e instanceof HttpError && e.status === 409 && /runs/.test(e.message)) throw e;
      }
    }
    this.jobs.set(job.id, job);
    this.queue.push(job);
    this.queue.sort((a, b) => b.priority - a.priority || a.createdAtMs - b.createdAtMs);
    this.stats.submitted++;
    this.persist(job);
    this.audit.write(user.id, "job.submit", job.id, { type });
    this.publish(job, "queued", { position: this.queue.indexOf(job) + 1 });
    this.pump();
    return job.public();
  }

  publish(job, type, data = {}) {
    this.hub?.publish(`job:${job.id}`, type, { id: job.id, status: job.status, ...data });
  }

  pump() {
    if (this.closed) return;
    if (this.cfg.workers === 0) {
      this.pumpInline();
      return;
    }
    for (const slot of this.slots) {
      if (!slot.worker || !slot.ready || slot.job) continue;
      const runningFor = (uid) => this.slots.filter((s) => s.job?.userId === uid).length;
      const idx = this.queue.findIndex((j) => runningFor(j.userId) < j.limits.maxRunning);
      if (idx === -1) break;
      const [job] = this.queue.splice(idx, 1);
      this.start(slot, job);
    }
  }

  start(slot, job) {
    slot.job = job;
    slot.busySince = Date.now();
    job.status = "running";
    job.startedAt = new Date().toISOString();
    job.startedMs = Date.now();
    this.stats.waitMs += job.startedMs - job.createdAtMs;
    job.timer = setTimeout(() => this.timeout(slot, job), job.limits.jobTimeoutSec * 1000);
    this.persist(job);
    this.publish(job, "started", { startedAt: job.startedAt });
    slot.worker.postMessage({
      t: "run",
      job: {
        id: job.id,
        type: job.type,
        spec: job.spec,
        user: { id: job.userId, role: job.role },
        limits: job.limits,
      },
      cfg: {
        dataDir: this.cfg.dataDir,
        notebook: this.cfg.notebook,
        notebookTimeoutMs: this.cfg.notebookTimeoutMs,
        notebookOutputKb: this.cfg.notebookOutputKb,
        servingCacheModels: this.cfg.servingCacheModels,
        userQuotaMb: this.cfg.userQuotaMb,
      },
    });
  }

  // ---- inline execution (pool size 0): runs on the main thread, one job at a time ----
  pumpInline() {
    if (this.inlineBusy) return;
    const idx = this.queue.findIndex(() => true);
    if (idx === -1) return;
    const [job] = this.queue.splice(idx, 1);
    this.inlineBusy = true;
    job.status = "running";
    job.startedAt = new Date().toISOString();
    job.startedMs = Date.now();
    this.persist(job);
    this.publish(job, "started", {});
    const slot = { job, inline: true };
    setImmediate(async () => {
      await executeJob(
        {
          job: {
            id: job.id,
            type: job.type,
            spec: job.spec,
            user: { id: job.userId, role: job.role },
            limits: job.limits,
          },
          cfg: {
            dataDir: this.cfg.dataDir,
            notebook: this.cfg.notebook,
            notebookTimeoutMs: this.cfg.notebookTimeoutMs,
            notebookOutputKb: this.cfg.notebookOutputKb,
          },
        },
        (m) => this.onMessage(slot, m),
        () => job.cancelRequested,
      );
      this.inlineBusy = false;
      this.pump();
    });
  }

  onMessage(slot, m) {
    if (m.t === "ready") {
      slot.ready = true;
      this.pump();
      return;
    }
    if (m.t === "idle") {
      slot.job = null;
      this.pump();
      return;
    }
    const job = slot.job;
    if (!job || TERMINAL.has(job.status)) return;
    if (m.t === "progress") {
      job.progress = m.fraction;
      job.message = m.message;
      this.publish(job, "progress", { fraction: m.fraction, message: m.message });
    } else if (m.t === "metrics") {
      if (job.runId) {
        try {
          this.tracker.logMetrics(job.userId, job.runId, m.entries);
        } catch {
          /* run deleted while training */
        }
      }
      this.publish(job, "metrics", { entries: m.entries });
    } else if (m.t === "event") this.publish(job, m.type, m.data);
    else if (m.t === "log") {
      job.logLines.push(m.line);
      if (job.logLines.length > 300) job.logLines.shift();
      this.publish(job, "log", { line: m.line });
    } else if (m.t === "result") this.complete(job, m.result);
    else if (m.t === "error") {
      const status = job.cancelRequested ? "cancelled" : job.timedOut ? "timeout" : "failed";
      this.finish(job, status, {
        error: {
          name: m.name,
          message: job.cancelRequested
            ? "Cancelled."
            : job.timedOut
              ? `The job exceeded its ${job.limits.jobTimeoutSec}s time limit.`
              : m.message,
          details: m.details,
        },
      });
    }
  }

  complete(job, result) {
    let out = result || {};
    try {
      if (out.bundle) {
        const wantsRegister = job.register?.name || job.spec?.register?.name;
        if (wantsRegister && out.registryInfo) {
          const reg = this.registry.register({ id: job.userId, role: job.role }, job.limits, {
            name: job.register?.name || job.spec.register.name,
            bundle: out.bundle,
            runId: job.runId,
            notes: job.register?.notes || job.spec.register?.notes || `Trained by ${job.id}`,
            tags: job.register?.tags || [],
            ...out.registryInfo,
          });
          out.registered = { name: reg.name, version: reg.version };
          if (
            job.spec?.register?.stage &&
            ["staging", "production"].includes(job.spec.register.stage)
          ) {
            this.registry.transition(
              { id: job.userId },
              reg.name,
              reg.version,
              job.spec.register.stage,
              { reason: `auto from ${job.id}`, force: false },
            );
            out.registered.stage = job.spec.register.stage;
          }
        } else
          out.registerHint =
            "Pass { register: { name } } in the job request to store this model in the registry.";
        delete out.bundle;
      }
      if (out.producedDataset) {
        const d = this.datasets.create({ id: job.userId, role: job.role }, job.limits, {
          name: out.producedDataset.name,
          frame: framify(out.producedDataset.frame),
          source: { type: "job", job: job.id },
        });
        out.producedDataset = { id: d.id, name: d.name, version: d.version, rows: d.rows };
      }
      if (Array.isArray(out.artifacts) && job.runId) {
        out.artifacts = out.artifacts.map((a) => {
          try {
            return this.tracker.logArtifact({ id: job.userId }, job.runId, a);
          } catch (e) {
            return { name: a.name, error: e.message };
          }
        });
      }
      delete out.registryInfo;
    } catch (e) {
      out.postProcessingError = e.message;
    }
    this.finish(job, "succeeded", { result: out });
  }

  finish(job, status, { result = null, error = null }) {
    if (TERMINAL.has(job.status)) return;
    clearTimeout(job.timer);
    clearTimeout(job.killTimer);
    job.status = status;
    job.endedAt = new Date().toISOString();
    job.durationMs = job.startedMs ? Date.now() - job.startedMs : 0;
    job.progress = status === "succeeded" ? 1 : job.progress;
    if (error) job.error = error;
    if (result) {
      const text = JSON.stringify(result);
      if (text.length > this.cfg.maxResultBytes) {
        job.resultNote = `The full result (${(text.length / 1048576).toFixed(1)} MB) exceeded the ${(this.cfg.maxResultBytes / 1048576).toFixed(0)} MB limit and was reduced.`;
        result = shrink(result, this.cfg.maxResultBytes);
      }
      try {
        this.resultsColl(job.userId).put(job.id, result);
        job.hasResult = true;
      } catch {
        job.resultNote = "The result could not be stored.";
      }
    }
    this.stats[
      status === "succeeded"
        ? "succeeded"
        : status === "failed"
          ? "failed"
          : status === "cancelled"
            ? "cancelled"
            : status === "timeout"
              ? "timeout"
              : "failed"
    ]++;
    this.stats.runMs += job.durationMs;
    if (job.runId) {
      const headline = result?.headline
        ? { [result.headline.metric]: result.headline.value }
        : null;
      try {
        this.tracker.finishRun(
          job.userId,
          job.runId,
          status === "succeeded" ? "finished" : status,
          {
            summary: headline,
            modelRef: result?.registered
              ? `${result.registered.name}@${result.registered.version}`
              : null,
            error: error?.message,
          },
        );
      } catch {
        /* run removed */
      }
    }
    this.persist(job);
    this.audit.write(job.userId, `job.${status}`, job.id, { type: job.type, ms: job.durationMs });
    this.publish(job, "done", {
      status,
      durationMs: job.durationMs,
      error: error ? { message: error.message } : null,
      headline: result?.headline ?? null,
      registered: result?.registered ?? null,
    });
    this.trimHistory(job.userId);
    // A worker slot is released only when that worker reports 'idle' (or dies). Releasing it here would let the next
    // job start while this one's final message is still in flight, and the late 'idle' would then orphan the new job.
    if (this.cfg.workers === 0) this.pump();
  }

  trimHistory(uid) {
    const coll = this.jobsColl(uid);
    const all = coll
      .list()
      .filter((j) => TERMINAL.has(j.status))
      .sort((a, b) => (a.endedAt || "").localeCompare(b.endedAt || ""));
    const extra = all.length - this.cfg.jobHistoryPerUser;
    for (let i = 0; i < extra; i++) {
      coll.del(all[i].id);
      this.resultsColl(uid).del(all[i].id);
      this.jobs.delete(all[i].id);
    }
  }

  timeout(slot, job) {
    if (TERMINAL.has(job.status)) return;
    job.timedOut = true;
    this.stopSlot(slot, job);
  }

  stopSlot(slot, job) {
    if (slot.inline) return;
    Atomics.store(slot.flag, 0, 1);
    job.killTimer = setTimeout(() => {
      if (slot.job === job && slot.worker) slot.worker.terminate();
    }, this.cfg.cancelGraceMs);
  }

  cancel(user, id) {
    const job = this.jobs.get(id) || this.loadJob(user.id, id);
    if (!job || (job.userId !== user.id && user.role !== "admin" && user.role !== "trainer"))
      throw new HttpError(404, "Job not found");
    if (TERMINAL.has(job.status)) return job.public();
    job.cancelRequested = true;
    if (job.status === "queued") {
      this.queue = this.queue.filter((j) => j !== job);
      this.finish(job, "cancelled", { error: { message: "Cancelled before it started." } });
    } else {
      const slot =
        this.slots.find((s) => s.job === job) || (this.inlineBusy ? { inline: true, job } : null);
      this.publish(job, "cancelling", {});
      if (slot) this.stopSlot(slot, job);
    }
    return job.public();
  }

  loadJob(uid, id) {
    const rec = this.jobsColl(uid).get(id);
    if (!rec) return null;
    const j = Object.assign(
      new Job({
        id,
        userId: uid,
        role: "student",
        type: rec.type,
        spec: rec.spec,
        priority: rec.priority,
        limits: {},
      }),
      rec,
      { id, userId: uid },
    );
    j.logLines = rec.log || [];
    return j;
  }

  get(user, id, ownerId = null) {
    const uid = ownerId || user.id;
    if (uid !== user.id && user.role !== "admin" && user.role !== "trainer")
      throw new HttpError(403, "Not allowed to view another learner's job");
    const job = this.jobs.get(id);
    if (job && job.userId === uid) return job.public();
    const rec = this.loadJob(uid, id);
    if (!rec) throw new HttpError(404, "Job not found");
    return rec.public();
  }

  result(user, id, ownerId = null) {
    const uid = ownerId || user.id;
    this.get(user, id, uid);
    const r = this.resultsColl(uid).get(id);
    if (!r)
      throw new HttpError(
        404,
        "This job has no stored result (it may still be running, failed, or was trimmed from history).",
      );
    return r;
  }

  list(user, { status = null, type = null, limit = 100, ownerId = null } = {}) {
    const uid = ownerId || user.id;
    if (uid !== user.id && user.role !== "admin" && user.role !== "trainer")
      throw new HttpError(403, "Not allowed");
    let rows = this.jobsColl(uid)
      .list()
      .map((r) => {
        const live = this.jobs.get(r.id);
        return live ? live.public() : { ...r, spec: undefined, log: undefined };
      });
    if (status) rows = rows.filter((j) => j.status === status);
    if (type) rows = rows.filter((j) => j.type === type);
    return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
  }

  overview() {
    const running = this.slots
      .filter((s) => s.job)
      .map((s) => ({
        slot: s.index,
        job: s.job.id,
        user: s.job.userId,
        type: s.job.type,
        runningMs: Date.now() - s.busySince,
        progress: s.job.progress,
      }));
    const done =
      this.stats.succeeded + this.stats.failed + this.stats.cancelled + this.stats.timeout;
    return {
      workers: {
        configured: this.cfg.workers,
        ready: this.slots.filter((s) => s.ready).length,
        busy: running.length,
        restarts: this.slots.reduce((n, s) => n + s.restarts, 0),
        inline: this.cfg.workers === 0,
      },
      queue: {
        length: this.queue.length,
        oldestWaitMs: this.queue.length
          ? Date.now() - Math.min(...this.queue.map((j) => j.createdAtMs))
          : 0,
        byUser: countBy(this.queue, (j) => j.userId),
      },
      running,
      totals: {
        ...this.stats,
        avgWaitMs: this.stats.submitted ? this.stats.waitMs / Math.max(1, done) : 0,
        avgRunMs: done ? this.stats.runMs / done : 0,
      },
    };
  }

  async shutdown() {
    this.closed = true;
    for (const job of [...this.jobs.values()]) {
      if (!TERMINAL.has(job.status)) {
        job.cancelRequested = true;
        this.finish(job, "interrupted", { error: { message: "The service was stopped." } });
      }
    }
    await Promise.all(this.slots.map((s) => s.worker?.terminate()));
  }
}

class Job {
  constructor({ id, userId, role, type, spec, priority, limits, register = null, track = true }) {
    Object.assign(this, { id, userId, role, type, spec, priority, limits, register, track });
    this.status = "queued";
    this.createdAtMs = Date.now();
    this.createdAt = new Date(this.createdAtMs).toISOString();
    this.progress = 0;
    this.message = "";
    this.logLines = [];
    this.runId = null;
    this.experimentId = null;
    this.cancelRequested = false;
    this.timedOut = false;
  }

  public() {
    return {
      id: this.id,
      userId: this.userId,
      type: this.type,
      status: this.status,
      priority: this.priority,
      progress: this.progress,
      message: this.message,
      createdAt: this.createdAt,
      startedAt: this.startedAt || null,
      endedAt: this.endedAt || null,
      durationMs: this.durationMs ?? null,
      runId: this.runId,
      experimentId: this.experimentId,
      error: this.error || null,
      hasResult: !!this.hasResult,
      resultNote: this.resultNote || null,
      spec: this.specStored ?? this.spec,
      log: this.logLines.slice(-40),
    };
  }
}

function flattenParams(type, spec) {
  const out = { jobType: type };
  for (const [k, v] of Object.entries(spec || {})) {
    if (["code", "text", "texts", "records", "csv"].includes(k)) continue;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      for (const [k2, v2] of Object.entries(v)) if (typeof v2 !== "object") out[`${k}.${k2}`] = v2;
    } else out[k] = v;
  }
  return out;
}

const countBy = (arr, fn) =>
  arr.reduce((o, x) => {
    const k = fn(x);
    o[k] = (o[k] || 0) + 1;
    return o;
  }, {});

const framify = (json) => Frame.fromJSON(json);

// Drops the biggest array fields until the serialised result fits, keeping scalars and summaries.
function shrink(result, limit) {
  const copy = { ...result };
  const sizes = Object.entries(copy)
    .map(([k, v]) => [k, JSON.stringify(v ?? null).length])
    .sort((a, b) => b[1] - a[1]);
  for (const [k] of sizes) {
    if (JSON.stringify(copy).length <= limit) break;
    copy[k] = { omitted: true, reason: "result too large" };
  }
  return copy;
}
