// Worker-thread entry and the shared job runner. A job runs in a dedicated worker so that CPU-heavy training never
// blocks the HTTP / WebSocket event loop. Cancellation is cooperative through a SharedArrayBuffer flag (tasks poll it
// between iterations); the manager hard-terminates the worker if a task ignores the flag for too long. Progress and
// metrics are batched so that tight training loops do not flood the message channel.
import { parentPort, workerData, isMainThread } from "node:worker_threads";
import path from "node:path";
import { LabStore, Collection } from "./store.mjs";
import { Frame, DataError } from "./dataset.mjs";
import { ModelRegistry } from "./modelreg.mjs";
import { CORE_TASKS } from "./tasks.mjs";
import { EXPLORE_TASKS } from "./tasks2.mjs";
import { NOTEBOOK_TASKS } from "./notebook.mjs";

export const TASKS = { ...CORE_TASKS, ...EXPLORE_TASKS, ...NOTEBOOK_TASKS };

const frameCache = new Map();

export function buildCtx(msg, send, isCancelled) {
  const { job, cfg } = msg;
  const store = new LabStore(cfg.dataDir);
  const registry = new ModelRegistry({ store, cfg, audit: { write() {} }, hub: null });
  const owner = job.user.id;
  let lastFlush = Date.now();
  let metricBuf = [];
  let lastProgress = 0;
  const flush = () => {
    if (metricBuf.length) {
      send({ t: "metrics", entries: metricBuf });
      metricBuf = [];
    }
    lastFlush = Date.now();
  };
  const ctx = {
    user: job.user,
    limits: job.limits,
    cfg,
    seed: job.spec?.seed ?? "ailab",
    cancelled: () => isCancelled(),
    progress: (f, message = "") => {
      const now = Date.now();
      if (now - lastProgress < 120 && f < 0.999) return;
      lastProgress = now;
      send({ t: "progress", fraction: Math.max(0, Math.min(1, f)), message });
    },
    metric: (key, value, step) => {
      if (typeof value !== "number" || !Number.isFinite(value)) return;
      metricBuf.push({ key, value, step });
      if (metricBuf.length >= 60 || Date.now() - lastFlush > 100) flush();
    },
    event: (type, data) => {
      flush();
      send({ t: "event", type, data });
    },
    log: (line) => send({ t: "log", line: String(line).slice(0, 500) }),
    frame: (id) => {
      const key = `${owner}/${id}`;
      if (frameCache.has(key)) return frameCache.get(key);
      const raw = new Collection(path.join(store.userDir(owner), "datasets"), { gz: true }).get(id);
      if (!raw) throw new DataError(`Dataset ${id} was not found`);
      const f = Frame.fromJSON(raw);
      frameCache.set(key, f);
      if (frameCache.size > 4) frameCache.delete(frameCache.keys().next().value);
      return f;
    },
    datasetMeta: (id) => {
      const m = new Collection(path.join(store.userDir(owner), "dataset-meta")).get(id);
      if (!m) throw new DataError(`Dataset ${id} was not found`);
      return { id, ...m };
    },
    model: (name, ref = {}) => {
      const v = registry.resolve(owner, name, {
        version: ref.version ?? null,
        stage: ref.stage ?? null,
      });
      return registry.load(owner, name, v);
    },
    flush,
  };
  return ctx;
}

// Runs one job to completion; `send` receives { t: 'progress' | 'metrics' | 'event' | 'log' | 'result' | 'error' }.
export async function executeJob(msg, send, isCancelled) {
  const task = TASKS[msg.job.type];
  const ctx = buildCtx(msg, send, isCancelled);
  try {
    if (!task)
      throw new DataError(`Unknown job type "${msg.job.type}"`, { available: Object.keys(TASKS) });
    const result = await task.run(msg.job.spec || {}, ctx);
    ctx.flush();
    // Tasks stop early and return partial results when the cancel flag is raised; that is a cancellation, not a success.
    if (isCancelled())
      send({ t: "error", name: "Cancelled", message: "Cancelled.", cancelled: true });
    else send({ t: "result", result });
  } catch (e) {
    ctx.flush();
    send({
      t: "error",
      name: e?.name || "Error",
      message: String(e?.message || e),
      details: e?.details || null,
      cancelled: isCancelled(),
      stack: process.env.AIL_DEBUG ? String(e?.stack || "") : undefined,
    });
  }
}

if (!isMainThread && workerData?.ailabWorker) {
  const flag = new Int32Array(workerData.flag);
  const isCancelled = () => Atomics.load(flag, 0) === 1;
  parentPort.on("message", async (msg) => {
    if (msg.t !== "run") return;
    Atomics.store(flag, 0, 0);
    await executeJob(msg, (m) => parentPort.postMessage(m), isCancelled);
    parentPort.postMessage({ t: "idle" });
  });
  parentPort.postMessage({ t: "ready" });
}
