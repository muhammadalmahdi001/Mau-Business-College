// Experiment tracking. An experiment groups runs; a run records parameters, a time-stamped metric stream (appended
// as JSON lines, broadcast live on the hub), small artifacts, and a final status. Runs can be compared side by side,
// ranked on a leaderboard, and mined for which hyper-parameters actually matter.
import { shortId } from "./codec.mjs";
import { paramImportance } from "./validation.mjs";
import { mean } from "./linalg.mjs";
import { HttpError } from "../_common/http.mjs";

const NAME_RE = /^[\p{L}\p{N} _.\-()]{1,80}$/u;
const KEY_RE = /^[A-Za-z0-9_./-]{1,64}$/;

// Largest-triangle-three-buckets downsampling keeps the visual shape of a curve with few points.
export function lttb(points, threshold) {
  const n = points.length;
  if (threshold >= n || threshold < 3) return points;
  const out = [points[0]];
  const every = (n - 2) / (threshold - 2);
  let a = 0;
  for (let i = 0; i < threshold - 2; i++) {
    const start = Math.floor((i + 1) * every) + 1;
    const end = Math.min(Math.floor((i + 2) * every) + 1, n);
    let avgX = 0;
    let avgY = 0;
    for (let j = start; j < end; j++) {
      avgX += points[j][0];
      avgY += points[j][1];
    }
    const len = Math.max(1, end - start);
    avgX /= len;
    avgY /= len;
    const rs = Math.floor(i * every) + 1;
    const re = Math.floor((i + 1) * every) + 1;
    let best = -1;
    let pick = rs;
    for (let j = rs; j < re; j++) {
      const area = Math.abs(
        (points[a][0] - avgX) * (points[j][1] - points[a][1]) -
          (points[a][0] - points[j][0]) * (avgY - points[a][1]),
      );
      if (area > best) {
        best = area;
        pick = j;
      }
    }
    out.push(points[pick]);
    a = pick;
  }
  out.push(points[n - 1]);
  return out;
}

export class ExperimentTracker {
  constructor({ store, cfg, audit, hub }) {
    Object.assign(this, { store, cfg, audit, hub });
  }

  exps(ownerId) {
    return this.store.coll(ownerId, "experiments");
  }
  runs(ownerId) {
    return this.store.coll(ownerId, "runs");
  }
  artifacts(ownerId, runId) {
    return this.store.coll(ownerId, `artifacts/${runId}`, { gz: true });
  }
  metricFile(runId) {
    return `metrics/${runId}.jsonl`;
  }

  createExperiment(user, limits, { name, description = "", tags = [] }) {
    if (!NAME_RE.test(String(name || "").trim()))
      throw new HttpError(400, "Experiment name: 1-80 letters, digits, spaces, dots or dashes");
    const all = this.exps(user.id).list();
    if (all.length >= limits.maxExperiments)
      throw new HttpError(409, `You can keep at most ${limits.maxExperiments} experiments`);
    if (all.some((e) => e.name === String(name).trim()))
      throw new HttpError(409, "An experiment with this name already exists");
    const id = `exp_${shortId(4)}`;
    const rec = {
      name: String(name).trim(),
      description: String(description).slice(0, 500),
      tags: (Array.isArray(tags) ? tags : []).slice(0, 10).map(String),
      createdAt: new Date().toISOString(),
      runs: 0,
    };
    this.exps(user.id).put(id, rec);
    this.audit.write(user.id, "experiment.create", id, { name: rec.name });
    return { id, ...rec };
  }

  ensureExperiment(user, limits, name) {
    const found = this.exps(user.id)
      .list()
      .find((e) => e.name === name);
    return found || this.createExperiment(user, limits, { name });
  }

  listExperiments(ownerId) {
    const runs = this.runs(ownerId).list();
    return this.exps(ownerId)
      .list()
      .map((e) => ({ ...e, runs: runs.filter((r) => r.experimentId === e.id).length }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  getExperiment(ownerId, id) {
    const e = this.exps(ownerId).get(id);
    if (!e) throw new HttpError(404, "Experiment not found");
    return { id, ...e };
  }

  deleteExperiment(user, id) {
    this.getExperiment(user.id, id);
    for (const r of this.runs(user.id)
      .list()
      .filter((x) => x.experimentId === id))
      this.deleteRun(user, r.id);
    this.exps(user.id).del(id);
    this.audit.write(user.id, "experiment.delete", id);
    return { deleted: id };
  }

  startRun(
    user,
    {
      experimentId,
      name = null,
      params = {},
      tags = [],
      jobId = null,
      datasetId = null,
      task = null,
      algorithm = null,
      notes = "",
      source = null,
    },
  ) {
    this.getExperiment(user.id, experimentId);
    const existing = this.runs(user.id)
      .list()
      .filter((r) => r.experimentId === experimentId);
    if (existing.length >= this.cfg.maxRunsPerExperiment)
      throw new HttpError(
        409,
        `This experiment already has ${existing.length} runs; delete old ones or start a new experiment.`,
      );
    const id = `run_${shortId(5)}`;
    const rec = {
      experimentId,
      name: name || `run-${existing.length + 1}`,
      status: "running",
      params: sanitizeParams(params),
      tags: (tags || []).slice(0, 10).map(String),
      jobId,
      datasetId,
      task,
      algorithm,
      notes: String(notes).slice(0, 2000),
      source,
      startedAt: new Date().toISOString(),
      endedAt: null,
      last: {},
      best: {},
      points: 0,
      artifacts: [],
      modelRef: null,
    };
    this.runs(user.id).put(id, rec);
    this.hub?.publish(`run:${id}`, "run.started", { id, name: rec.name, params: rec.params });
    return { id, ...rec };
  }

  getRun(ownerId, id) {
    const r = this.runs(ownerId).get(id);
    if (!r) throw new HttpError(404, "Run not found");
    return { id, ...r };
  }

  patchRun(user, id, patch) {
    const r = this.getRun(user.id, id);
    const { id: _i, ...rest } = r;
    if (patch.name !== undefined) rest.name = String(patch.name).slice(0, 80);
    if (patch.notes !== undefined) rest.notes = String(patch.notes).slice(0, 2000);
    if (patch.tags !== undefined) rest.tags = (patch.tags || []).slice(0, 10).map(String);
    if (patch.params) rest.params = { ...rest.params, ...sanitizeParams(patch.params) };
    this.runs(user.id).put(id, rest);
    return { id, ...rest };
  }

  // metrics: { key: value } at one step (or array of { key, value, step }).
  logMetrics(ownerId, runId, entries, step = null) {
    const r = this.getRun(ownerId, runId);
    const { id: _i, ...rest } = r;
    const list = Array.isArray(entries)
      ? entries
      : Object.entries(entries).map(([key, value]) => ({ key, value, step }));
    const now = Date.now();
    let written = 0;
    for (const e of list) {
      if (!KEY_RE.test(e.key) || typeof e.value !== "number" || !Number.isFinite(e.value)) continue;
      if (rest.points >= this.cfg.maxMetricPointsPerRun) break;
      const s = e.step ?? step ?? rest.points;
      this.store.appendLine(ownerId, this.metricFile(runId), { k: e.key, v: e.value, s, t: now });
      rest.points++;
      written++;
      rest.last[e.key] = e.value;
      const prev = rest.best[e.key];
      const lowerBetter = /loss|error|rmse|mae|nll|perplexity|regret/i.test(e.key);
      if (prev === undefined || (lowerBetter ? e.value < prev : e.value > prev))
        rest.best[e.key] = e.value;
      this.hub?.publish(`run:${runId}`, "metric", { key: e.key, value: e.value, step: s });
    }
    if (written) this.runs(ownerId).put(runId, rest);
    return { written, truncated: written < list.length };
  }

  metricKeys(ownerId, runId) {
    this.getRun(ownerId, runId);
    return [
      ...new Set(this.store.readLines(ownerId, this.metricFile(runId)).map((l) => l.k)),
    ].sort();
  }

  series(ownerId, runId, { key = null, maxPoints = 500 } = {}) {
    this.getRun(ownerId, runId);
    const lines = this.store.readLines(ownerId, this.metricFile(runId));
    const by = new Map();
    for (const l of lines) {
      if (key && l.k !== key) continue;
      if (!by.has(l.k)) by.set(l.k, []);
      by.get(l.k).push([l.s, l.v]);
    }
    const out = {};
    for (const [k, pts] of by)
      out[k] = lttb(
        pts.sort((a, b) => a[0] - b[0]),
        Math.max(10, maxPoints),
      );
    return out;
  }

  logArtifact(user, runId, { name, type = "json", data }) {
    const r = this.getRun(user.id, runId);
    if (!/^[A-Za-z0-9._-]{1,60}$/.test(String(name)))
      throw new HttpError(
        400,
        "Artifact names may contain letters, digits, dots, dashes and underscores",
      );
    if (r.artifacts.length >= 25 && !r.artifacts.some((a) => a.name === name))
      throw new HttpError(409, "A run can hold at most 25 artifacts");
    const size = JSON.stringify(data ?? null).length;
    if (size > 2 * 1048576) throw new HttpError(413, "An artifact may be at most 2 MB");
    const bytes = this.artifacts(user.id, runId).put(name, {
      type,
      data,
      at: new Date().toISOString(),
    });
    const { id: _i, ...rest } = r;
    rest.artifacts = [...rest.artifacts.filter((a) => a.name !== name), { name, type, bytes }];
    this.runs(user.id).put(runId, rest);
    this.hub?.publish(`run:${runId}`, "artifact", { name, type, bytes });
    return { name, type, bytes };
  }

  getArtifact(ownerId, runId, name) {
    this.getRun(ownerId, runId);
    const a = this.artifacts(ownerId, runId).get(name);
    if (!a) throw new HttpError(404, "Artifact not found");
    return a;
  }

  finishRun(
    ownerId,
    runId,
    status = "finished",
    { summary = null, modelRef = null, error = null } = {},
  ) {
    const r = this.getRun(ownerId, runId);
    const { id: _i, ...rest } = r;
    rest.status = status;
    rest.endedAt = new Date().toISOString();
    rest.durationMs = Date.parse(rest.endedAt) - Date.parse(rest.startedAt);
    if (summary) rest.summary = summary;
    if (modelRef) rest.modelRef = modelRef;
    if (error) rest.error = String(error).slice(0, 500);
    this.runs(ownerId).put(runId, rest);
    this.hub?.publish(`run:${runId}`, "run.finished", {
      id: runId,
      status,
      last: rest.last,
      modelRef,
    });
    return { id: runId, ...rest };
  }

  listRuns(
    ownerId,
    {
      experimentId = null,
      status = null,
      tag = null,
      sort = "startedAt",
      desc = true,
      limit = 200,
    } = {},
  ) {
    let rows = this.runs(ownerId).list();
    if (experimentId) rows = rows.filter((r) => r.experimentId === experimentId);
    if (status) rows = rows.filter((r) => r.status === status);
    if (tag) rows = rows.filter((r) => r.tags.includes(tag));
    const val = (r) =>
      sort.startsWith("metric:") ? (r.last[sort.slice(7)] ?? -Infinity) : r[sort];
    rows.sort((a, b) => (val(a) > val(b) ? 1 : val(a) < val(b) ? -1 : 0) * (desc ? -1 : 1));
    return rows.slice(0, limit);
  }

  deleteRun(user, runId) {
    this.getRun(user.id, runId);
    for (const a of this.artifacts(user.id, runId).ids()) this.artifacts(user.id, runId).del(a);
    this.store.removeFile(user.id, this.metricFile(runId));
    this.store.removeFile(user.id, `${this.metricFile(runId)}.1`);
    this.runs(user.id).del(runId);
    this.store.invalidate(user.id);
    return { deleted: runId };
  }

  compareRuns(ownerId, ids, { maxPoints = 200 } = {}) {
    if (ids.length < 2 || ids.length > 8) throw new HttpError(400, "Compare between 2 and 8 runs");
    const runs = ids.map((id) => this.getRun(ownerId, id));
    const keys = [...new Set(runs.flatMap((r) => Object.keys(r.params)))].sort();
    const params = keys.map((k) => ({
      param: k,
      values: runs.map((r) => r.params[k] ?? null),
      differs: new Set(runs.map((r) => JSON.stringify(r.params[k] ?? null))).size > 1,
    }));
    const metricKeys = [...new Set(runs.flatMap((r) => Object.keys(r.last)))].sort();
    const metrics = metricKeys.map((k) => ({
      metric: k,
      last: runs.map((r) => r.last[k] ?? null),
      best: runs.map((r) => r.best[k] ?? null),
    }));
    const curves = {};
    for (const k of metricKeys.slice(0, 6))
      curves[k] = runs.map((r) => this.series(ownerId, r.id, { key: k, maxPoints })[k] || []);
    return {
      runs: runs.map((r) => ({
        id: r.id,
        name: r.name,
        status: r.status,
        algorithm: r.algorithm,
        durationMs: r.durationMs ?? null,
      })),
      params,
      differingParams: params.filter((p) => p.differs).map((p) => p.param),
      metrics,
      curves,
    };
  }

  leaderboard(ownerId, experimentId, metric, { mode = "best", direction = null, top = 20 } = {}) {
    this.getExperiment(ownerId, experimentId);
    const lower = direction
      ? direction === "min"
      : /loss|error|rmse|mae|nll|perplexity|regret/i.test(metric);
    const rows = this.listRuns(ownerId, { experimentId })
      .map((r) => ({
        id: r.id,
        name: r.name,
        algorithm: r.algorithm,
        status: r.status,
        value: mode === "last" ? r.last[metric] : r.best[metric],
        params: r.params,
      }))
      .filter((r) => r.value !== undefined);
    rows.sort((a, b) => (lower ? a.value - b.value : b.value - a.value));
    return {
      metric,
      direction: lower ? "min" : "max",
      mode,
      rows: rows.slice(0, top).map((r, i) => ({ rank: i + 1, ...r })),
    };
  }

  // Which hyper-parameters explain the metric across all runs of an experiment.
  importance(ownerId, experimentId, metric, { direction = null } = {}) {
    const lower = direction
      ? direction === "min"
      : /loss|error|rmse|mae|nll|perplexity|regret/i.test(metric);
    const runs = this.listRuns(ownerId, { experimentId }).filter(
      (r) => r.best[metric] !== undefined,
    );
    if (runs.length < 6)
      return {
        metric,
        runs: runs.length,
        importances: [],
        note: "At least 6 runs with this metric are needed.",
      };
    const keys = [...new Set(runs.flatMap((r) => Object.keys(r.params)))];
    const space = {};
    for (const k of keys) {
      const vals = runs.map((r) => r.params[k]).filter((v) => v !== undefined && v !== null);
      if (vals.length < runs.length * 0.6) continue;
      if (vals.every((v) => typeof v === "number")) {
        const lo = Math.min(...vals);
        const hi = Math.max(...vals);
        if (hi > lo) space[k] = { type: "float", min: lo, max: hi, log: lo > 0 && hi / lo > 50 };
      } else if (new Set(vals.map(String)).size > 1 && new Set(vals.map(String)).size <= 8)
        space[k] = { type: "enum", choices: [...new Set(vals.map(String))] };
    }
    const trials = runs.map((r) => ({
      params: Object.fromEntries(
        Object.keys(space).map((k) => [
          k,
          space[k].type === "enum"
            ? String(r.params[k])
            : (r.params[k] ?? mean(runs.map((q) => Number(q.params[k]) || 0))),
        ]),
      ),
      value: r.best[metric],
    }));
    return {
      metric,
      runs: runs.length,
      direction: lower ? "min" : "max",
      importances: paramImportance(trials, space, !lower),
    };
  }

  parallelCoordinates(ownerId, experimentId, metric) {
    const runs = this.listRuns(ownerId, { experimentId }).filter(
      (r) => r.best[metric] !== undefined,
    );
    const keys = [...new Set(runs.flatMap((r) => Object.keys(r.params)))].slice(0, 12);
    return {
      metric,
      axes: keys,
      rows: runs.map((r) => ({
        id: r.id,
        name: r.name,
        value: r.best[metric],
        values: keys.map((k) => r.params[k] ?? null),
      })),
    };
  }
}

function sanitizeParams(params) {
  const out = {};
  for (const [k, v] of Object.entries(params || {}).slice(0, 60)) {
    if (!KEY_RE.test(k)) continue;
    if (typeof v === "number" || typeof v === "boolean" || v === null) out[k] = v;
    else if (typeof v === "string") out[k] = v.slice(0, 200);
    else {
      const text = JSON.stringify(v);
      out[k] = text.length <= 400 ? v : `${text.slice(0, 397)}...`;
    }
  }
  return out;
}
