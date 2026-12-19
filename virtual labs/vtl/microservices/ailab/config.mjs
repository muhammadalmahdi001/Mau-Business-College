// AILAB microservice configuration. Every value can be overridden by an environment variable;
// the defaults are safe for local development and conservative enough for a shared server.
import os from "node:os";
import path from "node:path";

const num = (v, d) => (v === undefined || v === "" || Number.isNaN(Number(v)) ? d : Number(v));
const bool = (v, d) => (v === undefined || v === "" ? d : /^(1|true|yes|on)$/i.test(String(v)));

export function loadConfig(env = process.env, overrides = {}) {
  const production = env.NODE_ENV === "production";
  const dataDir = path.resolve(env.AIL_DATA || path.join(process.cwd(), "ailab-data"));
  const cpus = Math.max(1, os.cpus().length);
  const cfg = {
    production,
    port: num(env.AIL_PORT, 4300),
    host: env.AIL_HOST || "127.0.0.1",
    dataDir,
    secret: env.VTL_SECRET || "dev-secret-change-me",
    serviceKey: env.AIL_SERVICE_KEY || "",

    // Compute: how many worker threads run training jobs at once, and how long one job may run.
    workers: num(env.AIL_WORKERS, Math.max(1, Math.min(4, cpus - 1))),
    workerHeapMb: num(env.AIL_WORKER_HEAP_MB, 1536),
    jobTimeoutSec: num(env.AIL_JOB_TIMEOUT_S, 900),
    cancelGraceMs: num(env.AIL_CANCEL_GRACE_MS, 4000),
    maxQueuePerUser: num(env.AIL_MAX_QUEUE_PER_USER, 20),
    maxRunningPerUser: num(env.AIL_MAX_RUNNING_PER_USER, 2),
    maxQueueTotal: num(env.AIL_MAX_QUEUE_TOTAL, 500),
    jobHistoryPerUser: num(env.AIL_JOB_HISTORY, 200),
    maxResultBytes: num(env.AIL_MAX_RESULT_KB, 4096) * 1024,

    // Data and storage limits per learner.
    userQuotaMb: num(env.AIL_USER_QUOTA_MB, 512),
    maxDatasetRows: num(env.AIL_DATASET_MAX_ROWS, 200000),
    maxDatasetCols: num(env.AIL_DATASET_MAX_COLS, 400),
    maxDatasetMb: num(env.AIL_DATASET_MAX_MB, 64),
    maxDatasetsPerUser: num(env.AIL_MAX_DATASETS, 60),
    maxModelsPerUser: num(env.AIL_MAX_MODELS, 80),
    maxExperimentsPerUser: num(env.AIL_MAX_EXPERIMENTS, 100),
    maxRunsPerExperiment: num(env.AIL_MAX_RUNS_PER_EXP, 2000),
    maxMetricPointsPerRun: num(env.AIL_MAX_METRIC_POINTS, 20000),

    // Realtime hub.
    hubReplay: num(env.AIL_HUB_REPLAY, 400),
    wsMaxBuffered: num(env.AIL_WS_MAX_BUFFERED, 1 << 20),
    wsMaxSubsPerSocket: num(env.AIL_WS_MAX_SUBS, 40),

    // Serving.
    servingCacheModels: num(env.AIL_SERVING_CACHE, 24),
    servingBatchMax: num(env.AIL_SERVING_BATCH_MAX, 2000),
    predictionLogMax: num(env.AIL_PRED_LOG_MAX, 5000),
    servingRatePerSec: num(env.AIL_SERVING_RATE, 200),
    uploadBurst: num(env.AIL_UPLOAD_BURST, 10),
    uploadRatePerSec: num(env.AIL_UPLOAD_RATE, 0.2),
    jobBurst: num(env.AIL_JOB_BURST, 12),
    jobRatePerSec: num(env.AIL_JOB_RATE, 0.4),
    apiBurst: num(env.AIL_API_BURST, 400),
    apiRatePerSec: num(env.AIL_API_RATE, 120),

    // Notebook cells run learner JavaScript inside a worker + vm context. This is not a hard security
    // boundary (see docs/AILAB.md), so it is off in production unless an operator turns it on.
    notebook: bool(env.AIL_NOTEBOOK, !production),
    notebookTimeoutMs: num(env.AIL_NOTEBOOK_TIMEOUT_MS, 20000),
    notebookOutputKb: num(env.AIL_NOTEBOOK_OUTPUT_KB, 256),
  };
  return Object.assign(cfg, overrides, { dataDir: path.resolve(overrides.dataDir || cfg.dataDir) });
}

export function limitsFor(cfg, role) {
  const mult = role === "admin" ? 3 : role === "trainer" ? 2 : 1;
  return {
    role,
    quotaMb: cfg.userQuotaMb * mult,
    maxRunning: cfg.maxRunningPerUser * mult,
    maxQueued: cfg.maxQueuePerUser * mult,
    maxDatasets: cfg.maxDatasetsPerUser * mult,
    maxModels: cfg.maxModelsPerUser * mult,
    maxExperiments: cfg.maxExperimentsPerUser * mult,
    maxRows: cfg.maxDatasetRows,
    maxCols: cfg.maxDatasetCols,
    jobTimeoutSec: cfg.jobTimeoutSec * (role === "student" ? 1 : 2),
    notebook: cfg.notebook,
  };
}
