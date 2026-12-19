// AILAB microservice: HTTP API under /api/v1/ailab, the realtime socket at /ws/ailab, and the lab console at
// /ailab/ui. Learners train, tune, explain and serve models; every long task is a job that streams live to the hub.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  Router,
  createService,
  bad,
  forbidden,
  notFound,
  reply,
  sse,
  tooMany,
  HttpError,
} from "../_common/http.mjs";
import { makeAuthenticator, verifyToken, bearerFrom } from "../_common/auth.mjs";
import { acceptUpgrade, refuse } from "../_common/ws.mjs";
import { createLogger } from "../_common/log.mjs";
import { Bucket } from "../_common/ratelimit.mjs";
import { loadConfig, limitsFor } from "./config.mjs";
import { LabStore, AuditLog } from "./store.mjs";
import { DatasetService } from "./datasets.mjs";
import { Hub } from "./realtime.mjs";
import { ExperimentTracker } from "./experiments.mjs";
import { ModelRegistry } from "./modelreg.mjs";
import { ServingEngine } from "./serving.mjs";
import { JobManager, jobTypes } from "./jobs.mjs";
import { describeAlgorithms } from "./models.mjs";
import {
  METRICS,
  score,
  classificationReport,
  regressionReport,
  rocCurve,
  calibration,
  defaultMetric,
} from "./metrics.mjs";
import { SCHEDULE_TYPES, OPTIMIZERS } from "./optim.mjs";
import { activationNames } from "./layers.mjs";
import { psiNumeric, ksTest, wasserstein1, welchT } from "./drift.mjs";
import { fairnessReport } from "./fairness.mjs";
import { acf, pacf, adfTest } from "./timeseries.mjs";
import { DataError } from "./dataset.mjs";
import { safeStringify } from "./codec.mjs";

const API = "/api/v1/ailab";
const VERSION = "1.0.0";
const UI_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "ui");
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".woff2": "font/woff2",
};

export async function createAilabApp(overrides = {}, env = process.env) {
  const cfg = loadConfig(env, overrides);
  const log = overrides.log || createLogger("ailab");
  fs.mkdirSync(cfg.dataDir, { recursive: true });
  const store = new LabStore(cfg.dataDir);
  const audit = new AuditLog(path.join(cfg.dataDir, "audit.jsonl"));
  const isStaff = (u) => u.role === "trainer" || u.role === "admin";

  const hub = new Hub({
    replay: cfg.hubReplay,
    maxBuffered: cfg.wsMaxBuffered,
    maxSubsPerSocket: cfg.wsMaxSubsPerSocket,
    authorize: (user, topic) => {
      const [kind, rest] = [
        topic.slice(0, topic.indexOf(":")),
        topic.slice(topic.indexOf(":") + 1),
      ];
      if (isStaff(user)) return true;
      if (kind === "user") return rest === user.id;
      if (kind === "model") return rest.startsWith(`${user.id}.`);
      if (kind === "job")
        return jobs.jobs.get(rest)?.userId === user.id || store.coll(user.id, "jobs").has(rest);
      if (kind === "run") return store.coll(user.id, "runs").has(rest);
      return false;
    },
  });
  const datasets = new DatasetService({ store, cfg, audit });
  const tracker = new ExperimentTracker({ store, cfg, audit, hub });
  const registry = new ModelRegistry({ store, cfg, audit, hub });
  const serving = new ServingEngine({ registry, store, cfg, audit, hub });
  const jobs = new JobManager({ cfg, store, audit, hub, tracker, registry, datasets });

  const authenticate = makeAuthenticator({ secret: cfg.secret, serviceKey: cfg.serviceKey });
  const apiBucket = new Bucket(cfg.apiBurst, cfg.apiRatePerSec);
  const jobBucket = new Bucket(cfg.jobBurst, cfg.jobRatePerSec);
  const uploadBucket = new Bucket(cfg.uploadBurst, cfg.uploadRatePerSec);
  const predictBuckets = new Map();
  const router = new Router();
  const staff = { roles: ["trainer", "admin"] };
  const admin = { roles: ["admin"] };
  const catalogue = [];
  const route = (method, p, handler, opts) => {
    catalogue.push({
      method: method.toUpperCase(),
      path: p,
      roles: opts?.roles || (opts?.public ? "public" : "any"),
    });
    router[method](`${API}${p}`, handler, opts);
  };
  const rl = (user) => {
    const r = apiBucket.take(user.id);
    if (!r.ok) throw tooMany("Slow down a little", r.retryAfterSec);
  };
  const limits = (user) => limitsFor(cfg, user.role);
  const ownerOf = (user, query) => {
    if (query?.owner && query.owner !== user.id) {
      if (!isStaff(user)) throw forbidden("Only staff can view another learner's work");
      return query.owner;
    }
    return user.id;
  };
  const obj = (b, what = "body") => {
    if (!b || typeof b !== "object" || Array.isArray(b))
      throw bad(`The ${what} must be a JSON object`);
    return b;
  };

  // ------------------------------------------------------------------ public
  route(
    "get",
    "/health",
    () => ({
      ok: true,
      service: "vtl-ailab",
      version: VERSION,
      jobs: jobs.overview().workers,
      queue: jobs.queue.length,
      hub: hub.stats(),
      uptimeSec: Math.round(process.uptime()),
    }),
    { public: true },
  );
  route("get", "/routes", () => ({ routes: catalogue }), { public: true });

  // ------------------------------------------------------------------ identity and capabilities
  route("get", "/me", ({ user }) => {
    rl(user);
    const lim = limits(user);
    const used = store.usage(user.id, 0);
    return {
      user,
      limits: lim,
      storage: {
        usedBytes: used,
        quotaBytes: lim.quotaMb * 1048576,
        percent: Math.round((100 * used) / (lim.quotaMb * 1048576)),
      },
      counts: {
        datasets: datasets.list(user).length,
        models: registry.list(user.id).length,
        experiments: tracker.listExperiments(user.id).length,
        activeJobs: jobs
          .list(user, { limit: 500 })
          .filter((j) => j.status === "running" || j.status === "queued").length,
      },
    };
  });

  route("get", "/capabilities", ({ user }) => {
    rl(user);
    return {
      algorithms: describeAlgorithms(),
      jobTypes: jobTypes(),
      metrics: Object.fromEntries(
        Object.entries(METRICS).map(([k, m]) => [k, { task: m.task, higherIsBetter: m.higher }]),
      ),
      optimizers: Object.keys(OPTIMIZERS),
      schedules: SCHEDULE_TYPES,
      activations: activationNames(),
      generators: datasets.generators(),
      notebook: cfg.notebook,
      forecastMethods: [
        "naive",
        "seasonal_naive",
        "drift",
        "mean",
        "moving_average",
        "holt_winters",
        "arima",
        "auto_arima",
      ],
      exploreMethods: {
        cluster: ["kmeans", "gmm", "dbscan", "agglomerative"],
        embed: ["pca", "mds", "tsne"],
        anomaly: ["iforest", "autoencoder", "gmm"],
        nlp: ["classify", "search", "embeddings", "keyphrases", "ngram", "bpe"],
        rl: ["gridworld", "bandit", "cartpole"],
      },
    };
  });

  // ------------------------------------------------------------------ datasets
  route("get", "/datasets", ({ user, query }) => {
    rl(user);
    return {
      datasets: query.owner ? datasets.list({ id: ownerOf(user, query) }) : datasets.list(user),
    };
  });
  route("get", "/datasets/generators", () => ({ generators: datasets.generators() }));

  route("post", "/datasets", async ({ user, json }) => {
    rl(user);
    const u = uploadBucket.take(user.id);
    if (!u.ok) throw tooMany("You are creating datasets too quickly", u.retryAfterSec);
    const b = obj(await json(cfg.maxDatasetMb * 1048576 + 65536));
    return reply(201, datasets.create(user, limits(user), b));
  });

  // Raw CSV body: POST /datasets/upload?name=…&target=…  (Content-Type: text/csv)
  route("post", "/datasets/upload", async ({ user, query, raw }) => {
    rl(user);
    const u = uploadBucket.take(user.id);
    if (!u.ok) throw tooMany("You are creating datasets too quickly", u.retryAfterSec);
    const body = await raw(cfg.maxDatasetMb * 1048576 + 65536);
    return reply(
      201,
      datasets.create(user, limits(user), {
        name: query.name,
        csv: body.toString("utf8"),
        target: query.target || null,
        task: query.task || null,
        description: query.description || "",
        delimiter: query.delimiter || null,
      }),
    );
  });

  route("get", "/datasets/:id", ({ user, params, query }) => {
    rl(user);
    return datasets.getMeta({ id: ownerOf(user, query) }, params.id);
  });
  route("patch", "/datasets/:id", async ({ user, params, json }) => {
    rl(user);
    return datasets.update(user, params.id, obj(await json()));
  });
  route("delete", "/datasets/:id", ({ user, params }) => {
    rl(user);
    return datasets.remove(user, params.id);
  });
  route("get", "/datasets/:id/preview", ({ user, params, query }) => {
    rl(user);
    return datasets.preview({ id: ownerOf(user, query) }, params.id, {
      offset: Number(query.offset) || 0,
      limit: Number(query.limit) || 50,
    });
  });
  route("get", "/datasets/:id/profile", ({ user, params, query }) => {
    rl(user);
    return datasets.profile({ id: ownerOf(user, query) }, params.id, {
      target: query.target || null,
    });
  });
  route("post", "/datasets/:id/derive", async ({ user, params, json }) => {
    rl(user);
    const b = obj(await json());
    return reply(201, datasets.derive(user, limits(user), params.id, b));
  });
  route("get", "/datasets/:id/download", ({ user, params, query, res }) => {
    rl(user);
    const csv = datasets.frame({ id: ownerOf(user, query) }, params.id).toCsv();
    res.writeHead(200, {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${params.id}.csv"`,
    });
    res.end(csv);
  });

  // ------------------------------------------------------------------ jobs
  route("get", "/jobs/types", () => ({ types: jobTypes() }));
  route("get", "/jobs", ({ user, query }) => {
    rl(user);
    return {
      jobs: jobs.list(user, {
        status: query.status,
        type: query.type,
        limit: Math.min(300, Number(query.limit) || 100),
        ownerId: ownerOf(user, query),
      }),
    };
  });

  route("post", "/jobs", async ({ user, json }) => {
    rl(user);
    const j = jobBucket.take(user.id);
    if (!j.ok) throw tooMany("You are submitting jobs too quickly", j.retryAfterSec);
    const b = obj(await json(1_500_000));
    if (!b.type) throw bad('Say which job to run: "type"');
    const spec = b.spec === undefined ? {} : obj(b.spec, "spec");
    if (spec.datasetId) datasets.getMeta(user, spec.datasetId);
    for (const k of ["referenceDatasetId", "currentDatasetId"])
      if (spec[k]) datasets.getMeta(user, spec[k]);
    if (spec.model?.name) registry.get(user.id, spec.model.name);
    return reply(
      202,
      jobs.submit(user, limits(user), {
        type: b.type,
        spec,
        priority: b.priority,
        experiment: b.experiment,
        runName: b.runName,
        track: b.track !== false,
        register: b.register || spec.register || null,
      }),
    );
  });

  route("get", "/jobs/:id", ({ user, params, query }) => {
    rl(user);
    return jobs.get(user, params.id, query.owner || null);
  });
  route("get", "/jobs/:id/result", ({ user, params, query }) => {
    rl(user);
    return jobs.result(user, params.id, query.owner || null);
  });
  route("delete", "/jobs/:id", ({ user, params }) => {
    rl(user);
    return jobs.cancel(user, params.id);
  });
  route("get", "/jobs/:id/events", ({ user, params, query }) => {
    rl(user);
    jobs.get(user, params.id, query.owner || null);
    return {
      events: hub.history(
        `job:${params.id}`,
        Number(query.since) || 0,
        Math.min(500, Number(query.limit) || 200),
      ),
    };
  });
  route("get", "/jobs/:id/stream", ({ user, params, query, req, res }) => {
    const job = jobs.get(user, params.id, query.owner || null);
    const stream = sse(res);
    const since = Number(req.headers["last-event-id"] || query.since) || 0;
    const handle = hub.attachSse(`job:${params.id}`, stream, { since });
    if (
      ["succeeded", "failed", "cancelled", "timeout", "interrupted"].includes(job.status) &&
      !hub.last(`job:${params.id}`, "done")
    ) {
      stream.write("done", { status: job.status });
    }
    res.on("close", () => handle.close());
  });

  // ------------------------------------------------------------------ experiments and runs
  route("get", "/experiments", ({ user, query }) => {
    rl(user);
    return { experiments: tracker.listExperiments(ownerOf(user, query)) };
  });
  route("post", "/experiments", async ({ user, json }) => {
    rl(user);
    return reply(201, tracker.createExperiment(user, limits(user), obj(await json())));
  });
  route("get", "/experiments/:id", ({ user, params, query }) => {
    rl(user);
    const o = ownerOf(user, query);
    return {
      ...tracker.getExperiment(o, params.id),
      runs: tracker.listRuns(o, { experimentId: params.id }),
    };
  });
  route("delete", "/experiments/:id", ({ user, params }) => {
    rl(user);
    return tracker.deleteExperiment(user, params.id);
  });
  route("get", "/experiments/:id/leaderboard", ({ user, params, query }) => {
    rl(user);
    if (!query.metric) throw bad("Pass ?metric=<name>");
    return tracker.leaderboard(ownerOf(user, query), params.id, query.metric, {
      mode: query.mode || "best",
      direction: query.direction || null,
      top: Number(query.top) || 20,
    });
  });
  route("get", "/experiments/:id/importance", ({ user, params, query }) => {
    rl(user);
    if (!query.metric) throw bad("Pass ?metric=<name>");
    return tracker.importance(ownerOf(user, query), params.id, query.metric, {
      direction: query.direction || null,
    });
  });
  route("get", "/experiments/:id/parallel", ({ user, params, query }) => {
    rl(user);
    if (!query.metric) throw bad("Pass ?metric=<name>");
    return tracker.parallelCoordinates(ownerOf(user, query), params.id, query.metric);
  });

  route("post", "/runs", async ({ user, json }) => {
    rl(user);
    const b = obj(await json());
    return reply(
      201,
      tracker.startRun(user, {
        experimentId: b.experimentId,
        name: b.name,
        params: b.params || {},
        tags: b.tags || [],
        notes: b.notes || "",
        source: { type: "api" },
      }),
    );
  });
  route("post", "/runs/compare", async ({ user, json, query }) => {
    rl(user);
    const b = obj(await json());
    if (!Array.isArray(b.ids)) throw bad("Send { ids: [runId, …] }");
    return tracker.compareRuns(ownerOf(user, query), b.ids.map(String));
  });
  route("get", "/runs/:id", ({ user, params, query }) => {
    rl(user);
    const o = ownerOf(user, query);
    return { ...tracker.getRun(o, params.id), metricKeys: tracker.metricKeys(o, params.id) };
  });
  route("patch", "/runs/:id", async ({ user, params, json }) => {
    rl(user);
    return tracker.patchRun(user, params.id, obj(await json()));
  });
  route("delete", "/runs/:id", ({ user, params }) => {
    rl(user);
    return tracker.deleteRun(user, params.id);
  });
  route("get", "/runs/:id/metrics", ({ user, params, query }) => {
    rl(user);
    return {
      series: tracker.series(ownerOf(user, query), params.id, {
        key: query.key || null,
        maxPoints: Math.min(2000, Number(query.maxPoints) || 500),
      }),
    };
  });
  route("post", "/runs/:id/metrics", async ({ user, params, json }) => {
    rl(user);
    const b = obj(await json());
    return tracker.logMetrics(
      user.id,
      params.id,
      Array.isArray(b.entries) ? b.entries : b.metrics || {},
      b.step ?? null,
    );
  });
  route("post", "/runs/:id/finish", async ({ user, params, json }) => {
    rl(user);
    const b = obj(await json().catch(() => ({})));
    return tracker.finishRun(user.id, params.id, b.status === "failed" ? "failed" : "finished", {
      summary: b.summary || null,
    });
  });
  route("post", "/runs/:id/artifacts", async ({ user, params, json }) => {
    rl(user);
    return reply(201, tracker.logArtifact(user, params.id, obj(await json(3_000_000))));
  });
  route("get", "/runs/:id/artifacts/:name", ({ user, params, query }) => {
    rl(user);
    return tracker.getArtifact(ownerOf(user, query), params.id, params.name);
  });

  // ------------------------------------------------------------------ models
  route("get", "/models", ({ user, query }) => {
    rl(user);
    return { models: registry.list(ownerOf(user, query)) };
  });
  route("post", "/models/import", async ({ user, json }) => {
    rl(user);
    const b = obj(await json(20_000_000));
    return reply(201, registry.importBundle(user, limits(user), b.document, { name: b.name }));
  });
  route("get", "/models/:name", ({ user, params, query }) => {
    rl(user);
    return registry.get(ownerOf(user, query), params.name);
  });
  route("delete", "/models/:name", ({ user, params, query }) => {
    rl(user);
    const out = registry.remove(user, params.name, query.version ? Number(query.version) : null, {
      force: query.force === "1",
    });
    if (!out.remaining) serving.forget(user.id, params.name);
    return out;
  });
  route("get", "/models/:name/versions/:v", ({ user, params, query }) => {
    rl(user);
    return registry.version(ownerOf(user, query), params.name, params.v);
  });
  route("post", "/models/:name/versions/:v/stage", async ({ user, params, json }) => {
    rl(user);
    const b = obj(await json());
    return registry.transition(user, params.name, params.v, b.stage, {
      reason: b.reason || "",
      force: !!b.force,
    });
  });
  route("patch", "/models/:name/versions/:v", async ({ user, params, json }) => {
    rl(user);
    return registry.annotate(user, params.name, params.v, obj(await json()));
  });
  route("get", "/models/:name/card", ({ user, params, query }) => {
    rl(user);
    const o = ownerOf(user, query);
    return registry.card(
      o,
      params.name,
      registry.resolve(o, params.name, {
        version: query.version ?? null,
        stage: query.stage ?? null,
      }),
    );
  });
  route("get", "/models/:name/lineage", ({ user, params, query }) => {
    rl(user);
    const o = ownerOf(user, query);
    return registry.lineage(
      o,
      params.name,
      registry.resolve(o, params.name, { version: query.version ?? null }),
    );
  });
  route("get", "/models/:name/compare", ({ user, params, query }) => {
    rl(user);
    if (!query.a || !query.b) throw bad("Pass ?a=<version>&b=<version>");
    return registry.compare(ownerOf(user, query), params.name, query.a, query.b);
  });
  route("get", "/models/:name/export", ({ user, params, query, res }) => {
    rl(user);
    const o = ownerOf(user, query);
    const doc = registry.exportBundle(
      o,
      params.name,
      registry.resolve(o, params.name, { version: query.version ?? null }),
    );
    res.writeHead(200, {
      "Content-Type": "application/json",
      "Content-Disposition": `attachment; filename="${params.name}.ailab-model.json"`,
    });
    res.end(safeStringify(doc));
  });
  route("get", "/models/:name/schema", ({ user, params, query }) => {
    rl(user);
    const o = ownerOf(user, query);
    let v = query.version ?? null;
    if (v === null) {
      try {
        v = registry.resolve(o, params.name, { stage: "production" });
      } catch {
        v = registry.resolve(o, params.name, {});
      }
    }
    return serving.schema(o, params.name, v);
  });

  // ---- serving
  route("post", "/models/:name/predict", async ({ user, params, query, json }) => {
    const key = `${user.id}/${params.name}`;
    if (!predictBuckets.has(key))
      predictBuckets.set(key, new Bucket(cfg.servingRatePerSec, cfg.servingRatePerSec));
    const r = predictBuckets.get(key).take(key);
    if (!r.ok)
      throw tooMany("This model is receiving requests faster than its rate limit", r.retryAfterSec);
    const b = obj(await json(8_000_000));
    const records = b.records ?? (b.record ? [b.record] : null);
    return serving.predict(user, ownerOf(user, query), params.name, {
      records,
      stage: b.stage ?? query.stage,
      version: b.version ?? query.version,
      requestKey: b.requestKey ?? null,
      explain: !!b.explain,
      threshold: b.threshold ?? null,
      lenient: b.strict ? false : true,
      logInputs: !!b.logInputs,
    });
  });
  route("post", "/models/:name/feedback", async ({ user, params, json }) => {
    rl(user);
    const b = obj(await json());
    if (!b.requestId) throw bad("Send { requestId, actual }");
    return serving.feedback(user.id, params.name, b);
  });
  route("get", "/models/:name/monitor", ({ user, params, query }) => {
    rl(user);
    return serving.monitor(ownerOf(user, query), params.name);
  });
  route("get", "/models/:name/log", ({ user, params, query }) => {
    rl(user);
    return {
      entries: serving.recentLog(
        ownerOf(user, query),
        params.name,
        Math.min(500, Number(query.limit) || 100),
      ),
    };
  });
  route("get", "/models/:name/routing", ({ user, params, query }) => {
    rl(user);
    registry.get(ownerOf(user, query), params.name);
    return serving.state(ownerOf(user, query), params.name).routing;
  });
  route("put", "/models/:name/routing", async ({ user, params, json }) => {
    rl(user);
    return serving.setRouting(user, params.name, obj(await json()));
  });

  // ------------------------------------------------------------------ light synchronous tools
  route("post", "/tools/metrics", async ({ user, json }) => {
    rl(user);
    const b = obj(await json());
    const { task, yTrue, yPred, proba } = b;
    if (
      !Array.isArray(yTrue) ||
      !Array.isArray(yPred) ||
      yTrue.length !== yPred.length ||
      !yTrue.length ||
      yTrue.length > 100000
    )
      throw bad("Send equal-length arrays yTrue and yPred (at most 100,000 values)");
    if (task === "regression") return regressionReport(yTrue.map(Number), yPred.map(Number));
    const classes = [...new Set([...yTrue, ...yPred].map(String))].sort();
    const t = yTrue.map((v) => classes.indexOf(String(v)));
    const p = yPred.map((v) => classes.indexOf(String(v)));
    const out = {
      classes,
      report: classificationReport(
        t,
        p,
        classes.map((_, k) => k),
      ),
    };
    if (Array.isArray(proba) && proba.length === yTrue.length && classes.length === 2) {
      const s = proba.map((v) => (Array.isArray(v) ? v[1] : Number(v)));
      out.roc = rocCurve(t, s);
      out.calibration = calibration(
        t,
        s.map((v) => [1 - v, v]),
        10,
      );
    }
    return out;
  });

  route("post", "/tools/compare-samples", async ({ user, json }) => {
    rl(user);
    const b = obj(await json());
    const a = (b.reference || []).map(Number).filter(Number.isFinite);
    const c = (b.current || []).map(Number).filter(Number.isFinite);
    if (a.length < 10 || c.length < 10 || a.length > 100000 || c.length > 100000)
      throw bad("Each sample needs between 10 and 100,000 numbers");
    return {
      psi: psiNumeric(a, c).psi,
      ks: ksTest(a, c),
      welch: welchT(a, c),
      wasserstein: wasserstein1(a, c),
    };
  });

  route("post", "/tools/fairness", async ({ user, json }) => {
    rl(user);
    const b = obj(await json());
    if (
      ![b.yTrue, b.yPred, b.groups].every(Array.isArray) ||
      b.yTrue.length !== b.yPred.length ||
      b.yTrue.length !== b.groups.length
    )
      throw bad("Send equal-length arrays yTrue, yPred (0/1) and groups");
    return fairnessReport(b.yTrue.map(Number), b.yPred.map(Number), b.groups.map(String), {
      scores: Array.isArray(b.scores) ? b.scores.map(Number) : null,
      reference: b.reference,
    });
  });

  route("post", "/tools/series", async ({ user, json }) => {
    rl(user);
    const b = obj(await json());
    const x = (b.values || []).map(Number);
    if (x.length < 20 || x.length > 50000 || x.some((v) => !Number.isFinite(v)))
      throw bad('Send 20-50,000 finite numbers as "values"');
    try {
      return { n: x.length, acf: acf(x, 40), pacf: pacf(x, 20), adf: adfTest(x) };
    } catch (e) {
      throw new HttpError(422, `The series could not be analysed: ${e.message}`);
    }
  });

  // ------------------------------------------------------------------ staff and admin
  route(
    "get",
    "/admin/overview",
    () => ({
      jobs: jobs.overview(),
      hub: hub.stats(),
      serving: [...serving.states.values()].map((s) => ({
        owner: s.ownerId,
        model: s.name,
        requests: s.requests,
        errors: s.errors,
      })),
      users: store.users().length,
    }),
    staff,
  );
  route(
    "get",
    "/admin/users",
    () => ({
      users: store.users().map((id) => ({
        id,
        storageBytes: store.usage(id),
        datasets: store.coll(id, "dataset-meta").ids().length,
        models: store.coll(id, "model-meta").ids().length,
        jobs: store.coll(id, "jobs").ids().length,
      })),
    }),
    staff,
  );
  route(
    "get",
    "/admin/jobs",
    ({ user, query }) => ({
      jobs: query.user
        ? jobs.list(user, { ownerId: query.user, limit: 200 })
        : [...jobs.jobs.values()]
            .filter(
              (j) =>
                !["succeeded", "failed", "cancelled", "timeout", "interrupted"].includes(j.status),
            )
            .map((j) => j.public()),
    }),
    staff,
  );
  route(
    "post",
    "/admin/jobs/:id/cancel",
    ({ user, params }) => jobs.cancel(user, params.id),
    staff,
  );
  route(
    "get",
    "/admin/audit",
    ({ query }) => ({
      entries: audit.tail(Math.min(500, Number(query.limit) || 100), {
        actor: query.actor,
        action: query.action,
      }),
      verify: audit.verify(),
    }),
    admin,
  );

  // ------------------------------------------------------------------ lab console (static, public)
  const serveUi = ({ params, res }) => {
    const name = params?.file || "index.html";
    if (!/^[A-Za-z0-9._-]+$/.test(name)) throw notFound();
    const file = path.join(UI_DIR, name);
    if (!file.startsWith(UI_DIR) || !fs.existsSync(file)) throw notFound();
    res.writeHead(200, {
      "Content-Type": MIME[path.extname(file)] || "application/octet-stream",
      "Cache-Control": "no-cache",
    });
    res.end(fs.readFileSync(file));
  };
  router.get("/ailab/ui", serveUi, { public: true });
  router.get("/ailab/ui/:file", serveUi, { public: true });

  // ------------------------------------------------------------------ WebSocket: /ws/ailab?token=…
  const onUpgrade = (req, socket) => {
    try {
      const url = new URL(req.url, "http://x");
      if (url.pathname !== "/ws/ailab") {
        refuse(socket, 404, "Not Found");
        return;
      }
      let user;
      try {
        user = verifyToken(cfg.secret, bearerFrom(req, url));
      } catch {
        refuse(socket, 401, "Unauthorized");
        return;
      }
      const ws = acceptUpgrade(req, socket);
      if (!ws) return;
      hub.attachSocket(ws, user);
    } catch (e) {
      log.error("ws upgrade failed", { err: String(e) });
      try {
        socket.destroy();
      } catch {
        /* already gone */
      }
    }
  };

  const svc = createService({
    name: "ailab",
    router,
    authenticate,
    log,
    onUpgrade,
    maxBody: 2_000_000,
  });
  const { server } = svc;
  const close = async () => {
    hub.close();
    await jobs.shutdown();
    await new Promise((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections?.();
    });
  };
  const origClose = server.close.bind(server);
  server.close = (cb) => {
    hub.close();
    jobs.shutdown().finally(() => {
      origClose(cb);
      server.closeAllConnections?.();
    });
    return server;
  };
  return {
    server,
    cfg,
    store,
    audit,
    hub,
    datasets,
    tracker,
    registry,
    serving,
    jobs,
    router,
    close,
    catalogue,
  };
}

export { DataError, HttpError, defaultMetric, score };
