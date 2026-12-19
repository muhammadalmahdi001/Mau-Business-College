// Online inference. Raw JSON records are validated against the design plan, transformed exactly as in training,
// scored, and returned with probabilities / intervals / optional Shapley explanations. Around that sit the things a
// served model needs: version routing (stage, A/B split, shadow comparison, canary with automatic rollback), a
// prediction log, delayed ground-truth feedback that yields live accuracy and error-stream drift detection,
// latency percentiles, and input-drift monitoring against the training baseline. All events go out on the hub.
import crypto from "node:crypto";
import { transformRecords, validateRecord } from "./preprocess.mjs";
import { shapleyValues } from "./explain.mjs";
import { DriftMonitor, DDM, PageHinkley } from "./drift.mjs";
import { argmax, quantile, mean, round } from "./linalg.mjs";
import { shortId } from "./codec.mjs";
import { HttpError } from "../_common/http.mjs";

const ROUTING_DEFAULT = {
  mode: "single",
  primary: { stage: "production" },
  candidates: [],
  shadow: null,
  canary: null,
};

export class ServingEngine {
  constructor({ registry, store, cfg, audit, hub }) {
    Object.assign(this, { registry, store, cfg, audit, hub });
    this.states = new Map();
  }

  state(ownerId, name) {
    const key = `${ownerId}/${name}`;
    let s = this.states.get(key);
    if (!s) {
      s = {
        key,
        ownerId,
        name,
        requests: 0,
        rows: 0,
        errors: 0,
        byVersion: new Map(),
        pending: new Map(),
        alerts: [],
        routing: this.loadRouting(ownerId, name),
        lastDriftStatus: "stable",
        startedAt: Date.now(),
      };
      this.states.set(key, s);
    }
    return s;
  }

  version(s, v) {
    if (!s.byVersion.has(v)) {
      s.byVersion.set(v, {
        version: v,
        requests: 0,
        rows: 0,
        errors: 0,
        latencies: [],
        monitor: null,
        live: { n: 0, correct: 0, absErr: 0, window: [] },
        ddm: new DDM(),
        ph: new PageHinkley({ threshold: 20 }),
        shadow: { compared: 0, disagreements: 0, meanAbsDiff: 0 },
      });
    }
    return s.byVersion.get(v);
  }

  routingColl(ownerId) {
    return this.store.coll(ownerId, "serving");
  }
  loadRouting(ownerId, name) {
    return this.routingColl(ownerId).get(name) || { ...ROUTING_DEFAULT };
  }

  setRouting(user, name, routing) {
    this.registry.get(user.id, name);
    const mode = routing.mode || "single";
    if (!["single", "ab", "shadow", "canary"].includes(mode))
      throw new HttpError(400, "mode must be single, ab, shadow or canary");
    const resolveRef = (ref) => {
      const v = this.registry.resolve(user.id, name, ref || {});
      return { version: v };
    };
    const clean = {
      mode,
      primary: routing.primary ? resolveRef(routing.primary) : { stage: "production" },
      candidates: [],
      shadow: null,
      canary: null,
    };
    if (mode === "ab") {
      const cands = routing.candidates || [];
      if (cands.length < 2)
        throw new HttpError(400, "A/B routing needs at least two candidates with weights");
      const total = cands.reduce((s, c) => s + Number(c.weight || 0), 0);
      if (!(total > 0)) throw new HttpError(400, "Candidate weights must be positive");
      clean.candidates = cands.map((c) => ({ ...resolveRef(c), weight: Number(c.weight) / total }));
    }
    if (mode === "shadow") {
      if (!routing.shadow) throw new HttpError(400, "Shadow mode needs a shadow version");
      clean.shadow = resolveRef(routing.shadow);
    }
    if (mode === "canary") {
      const c = routing.canary || {};
      const percent = Number(c.percent);
      if (!(percent > 0 && percent <= 50))
        throw new HttpError(400, "Canary percent must be between 0 and 50");
      clean.canary = {
        ...resolveRef(c),
        percent,
        rollback: {
          maxErrorRate: Number(c.maxErrorRate ?? 0.05),
          minRequests: Number(c.minRequests ?? 20),
          maxP95Ms: Number(c.maxP95Ms ?? 2000),
          minAgreement: c.minAgreement === undefined ? null : Number(c.minAgreement),
        },
        active: true,
      };
    }
    this.routingColl(user.id).put(name, clean);
    const s = this.state(user.id, name);
    s.routing = clean;
    this.audit.write(user.id, "serving.routing", name, { mode });
    this.hub?.publish(`model:${user.id}.${name}`, "routing", { mode, routing: clean });
    return clean;
  }

  pick(s, requestKey, explicit) {
    const r = s.routing;
    const ownerId = s.ownerId;
    const name = s.name;
    if (explicit && (explicit.version != null || explicit.stage))
      return { ref: this.registry.resolve(ownerId, name, explicit), role: "explicit" };
    const primary = () => {
      try {
        return this.registry.resolve(
          ownerId,
          name,
          r.primary?.version != null
            ? { version: r.primary.version }
            : { stage: r.primary?.stage || "production" },
        );
      } catch {
        return this.registry.resolve(ownerId, name, {});
      }
    };
    const bucket = (salt) =>
      parseInt(
        crypto.createHash("sha256").update(`${salt}:${requestKey}`).digest("hex").slice(0, 8),
        16,
      ) / 0xffffffff;
    if (r.mode === "ab") {
      let u = bucket("ab");
      for (const c of r.candidates) {
        if (u < c.weight) return { ref: c.version, role: "ab" };
        u -= c.weight;
      }
      return { ref: r.candidates.at(-1).version, role: "ab" };
    }
    if (r.mode === "canary" && r.canary?.active && bucket("canary") * 100 < r.canary.percent)
      return { ref: r.canary.version, role: "canary" };
    return { ref: primary(), role: "primary" };
  }

  // records: array of raw objects. Returns the response body.
  predict(
    user,
    ownerId,
    name,
    {
      records,
      stage,
      version,
      requestKey = null,
      explain = false,
      threshold = null,
      lenient = true,
      logInputs = false,
    },
  ) {
    if (!Array.isArray(records) || !records.length)
      throw new HttpError(400, 'Send "records": a non-empty array of objects');
    if (records.length > this.cfg.servingBatchMax)
      throw new HttpError(413, `At most ${this.cfg.servingBatchMax} records per request`);
    const s = this.state(ownerId, name);
    const requestId = `req_${shortId(6)}`;
    const t0 = process.hrtime.bigint();
    const { ref, role } = this.pick(s, requestKey ?? requestId, { stage, version });
    const vs = this.version(s, ref);
    s.requests++;
    vs.requests++;
    let loaded;
    try {
      loaded = this.registry.load(ownerId, name, ref);
    } catch (e) {
      s.errors++;
      vs.errors++;
      this.afterRequest(s, vs, role, true, 0);
      throw e;
    }
    const { model, bundle, meta } = loaded;
    const plan = bundle.plan;
    const warnings = [];
    const issues = records
      .map((r, i) => ({ i, issues: validateRecord(plan, r) }))
      .filter((x) => x.issues.length);
    const hard = issues.filter((x) => x.issues.some((q) => q.level === "error"));
    if (hard.length) {
      s.errors++;
      vs.errors++;
      this.afterRequest(s, vs, role, true, 0);
      throw new HttpError(422, "Some records are invalid", {
        records: hard
          .slice(0, 10)
          .map((h) => ({ index: h.i, problems: h.issues.filter((q) => q.level === "error") })),
        hint: "Each record must contain the input fields listed by GET /models/:name/schema",
      });
    }
    if (!lenient && issues.length) {
      s.errors++;
      vs.errors++;
      this.afterRequest(s, vs, role, true, 0);
      throw new HttpError(422, "Strict mode: records have warnings", {
        records: issues.slice(0, 10),
      });
    }
    const warnCount = issues.reduce(
      (n, x) => n + x.issues.filter((q) => q.level === "warn").length,
      0,
    );
    if (warnCount)
      warnings.push(
        `${warnCount} field warning(s): missing values were filled with training defaults or unseen categories were encountered.`,
      );
    let X;
    let out;
    try {
      X = transformRecords(plan, records);
      out = this.score(bundle, model, X, { threshold });
    } catch (e) {
      s.errors++;
      vs.errors++;
      this.afterRequest(s, vs, role, true, 0);
      throw e instanceof HttpError ? e : new HttpError(500, `Prediction failed: ${e.message}`);
    }
    let explanations = null;
    if (explain) {
      if (records.length > 20)
        warnings.push(
          "Explanations are computed for at most 20 records per request; none were returned.",
        );
      else explanations = this.explain(bundle, model, X, plan, out.classIndex);
    }
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    s.rows += records.length;
    vs.rows += records.length;
    vs.latencies.push(ms);
    if (vs.latencies.length > 1000) vs.latencies.shift();
    if (!vs.monitor) vs.monitor = new DriftMonitor(plan, { window: 500, minRows: 50 });
    vs.monitor.observe(records);
    const record = {
      requestId,
      ts: Date.now(),
      version: ref,
      role,
      n: records.length,
      ms: round(ms, 2),
      predictions: out.rows.map((r) =>
        plan.task === "classification"
          ? { label: r.label, confidence: r.confidence }
          : { value: r.value },
      ),
      ...(logInputs ? { inputs: records } : {}),
    };
    this.log(s, ownerId, record, out, records);
    this.afterRequest(s, vs, role, false, ms);
    if (s.routing.mode === "shadow" && s.routing.shadow && s.routing.shadow.version !== ref)
      this.runShadow(s, plan, X, out, requestId);
    if (vs.monitor.total % 50 < records.length) this.checkDrift(s, vs, plan);
    return {
      requestId,
      model: {
        name,
        version: ref,
        stage: meta.stage,
        algorithm: meta.algorithm,
        checksum: meta.checksum.slice(0, 12),
      },
      route: role,
      task: plan.task,
      predictions: out.rows,
      ...(explanations ? { explanations } : {}),
      ...(issues.length ? { fieldNotes: issues.slice(0, 10) } : {}),
      warnings,
      latencyMs: round(ms, 2),
    };
  }

  score(bundle, model, X, { threshold = null } = {}) {
    const plan = bundle.plan;
    if (plan.task === "regression") {
      const vals = Array.from(model.predictValues(X));
      const q = bundle.conformal?.q ?? null;
      return {
        classIndex: null,
        rows: vals.map((v) => ({
          value: v,
          ...(q !== null ? { interval: [v - q, v + q], coverage: bundle.conformal.coverage } : {}),
        })),
      };
    }
    let proba = model.predictProba(X);
    const cal = bundle.calibrator;
    if (cal && plan.classes.length === 2)
      proba = proba.map((p, i) => {
        const c = cal.transform([p[1]])[0];
        return Float64Array.of(1 - c, c);
      });
    const th = threshold ?? bundle.threshold ?? null;
    const rows = proba.map((p) => {
      let k = argmax(p);
      if (plan.classes.length === 2 && th !== null) k = p[1] >= th ? 1 : 0;
      const sorted = Array.from(p).sort((a, b) => b - a);
      return {
        label: plan.classes[k],
        labelIndex: k,
        confidence: p[k],
        margin: sorted[0] - (sorted[1] ?? 0),
        probabilities: Object.fromEntries(plan.classes.map((c, i) => [c, p[i]])),
      };
    });
    return { classIndex: plan.classes.length === 2 ? 1 : null, rows, proba };
  }

  explain(bundle, model, X, plan, classIndex) {
    const bg = bundle.background;
    if (!bg || !bg.length) return null;
    const f =
      plan.task === "classification"
        ? (rows) => model.predictProba(rows).map((p) => p[classIndex ?? 1])
        : (rows) => Array.from(model.predictValues(rows));
    return X.map((x, i) => {
      const r = shapleyValues(f, x, bg, { samples: 40, seed: `serve/${i}` });
      const top = r.values
        .map((v, j) => ({ feature: plan.featureNames[j], contribution: v, value: x[j] }))
        .sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution))
        .slice(0, 6);
      return {
        baseValue: r.baseValue,
        prediction: r.prediction,
        top,
        method: "Shapley sampling (permutation, 40 samples) against the training background",
      };
    });
  }

  runShadow(s, plan, X, out, requestId) {
    try {
      const sv = s.routing.shadow.version;
      const { model, bundle } = this.registry.load(s.ownerId, s.name, sv);
      const shadow = this.score(bundle, model, X, {});
      const st = this.version(s, sv).shadow;
      shadow.rows.forEach((r, i) => {
        st.compared++;
        if (plan.task === "classification") {
          if (r.label !== out.rows[i].label) st.disagreements++;
        } else {
          st.meanAbsDiff += (Math.abs(r.value - out.rows[i].value) - st.meanAbsDiff) / st.compared;
        }
      });
      if (st.compared % 25 === 0)
        this.hub?.publish(`model:${s.ownerId}.${s.name}`, "shadow", {
          version: sv,
          compared: st.compared,
          disagreementRate: st.compared ? st.disagreements / st.compared : 0,
          meanAbsDiff: st.meanAbsDiff,
          requestId,
        });
    } catch (e) {
      this.alert(s, "shadow_error", `Shadow version failed: ${e.message}`);
    }
  }

  log(s, ownerId, record, out, records) {
    this.store.appendLine(ownerId, `predlog/${s.name}.jsonl`, record, { maxBytes: 2 * 1048576 });
    s.pending.set(record.requestId, {
      version: record.version,
      preds: out.rows,
      records,
      at: record.ts,
      plan: null,
    });
    if (s.pending.size > this.cfg.predictionLogMax) s.pending.delete(s.pending.keys().next().value);
  }

  afterRequest(s, vs, role, failed, ms) {
    const r = s.routing;
    if (role === "canary" && r.canary?.active) {
      const c = r.canary;
      const cs = this.version(s, c.version);
      const rb = c.rollback;
      if (cs.requests >= rb.minRequests) {
        const errRate = cs.errors / cs.requests;
        const p95 = cs.latencies.length ? quantile(cs.latencies, 0.95) : 0;
        const bad =
          errRate > rb.maxErrorRate
            ? `error rate ${round(errRate, 3)} > ${rb.maxErrorRate}`
            : p95 > rb.maxP95Ms
              ? `p95 latency ${round(p95, 1)}ms > ${rb.maxP95Ms}ms`
              : null;
        if (bad) {
          c.active = false;
          this.routingColl(s.ownerId).put(s.name, r);
          this.audit.write("system", "serving.canary_rollback", `${s.name}@${c.version}`, {
            reason: bad,
          });
          this.alert(
            s,
            "canary_rollback",
            `Canary v${c.version} was rolled back automatically: ${bad}.`,
          );
          this.hub?.publish(`model:${s.ownerId}.${s.name}`, "canary.rollback", {
            version: c.version,
            reason: bad,
          });
        }
      }
    }
    if (failed)
      this.hub?.publish(`model:${s.ownerId}.${s.name}`, "error", {
        version: vs.version,
        errors: vs.errors,
      });
  }

  checkDrift(s, vs, plan) {
    const r = vs.monitor.check();
    if (!r.ready) return;
    if (r.status !== s.lastDriftStatus) {
      this.alert(
        s,
        `drift_${r.status}`,
        r.status === "stable"
          ? "Input distribution is back to normal."
          : `Input drift ${r.status === "drifted" ? "detected" : "suspected"} on: ${r.topDrift.join(", ")}.`,
      );
      s.lastDriftStatus = r.status;
    }
    this.hub?.publish(`model:${s.ownerId}.${s.name}`, "drift", {
      version: vs.version,
      status: r.status,
      top: r.features.slice(0, 5),
    });
  }

  alert(s, code, message) {
    const a = { at: new Date().toISOString(), code, message };
    s.alerts.push(a);
    if (s.alerts.length > 50) s.alerts.shift();
    this.hub?.publish(`model:${s.ownerId}.${s.name}`, "alert", a);
  }

  // Ground truth for an earlier request: updates live accuracy / error and the error-stream drift detectors.
  feedback(ownerId, name, { requestId, actual, index = 0 }) {
    const s = this.state(ownerId, name);
    const p = s.pending.get(requestId);
    if (!p)
      throw new HttpError(
        404,
        "That request is no longer in the feedback window (or was never served by this process)",
      );
    const actuals = Array.isArray(actual) ? actual : [actual];
    const vs = this.version(s, p.version);
    const { bundle } = this.registry.load(ownerId, name, p.version);
    const plan = bundle.plan;
    let used = 0;
    actuals.forEach((a, k) => {
      const pred = p.preds[index + k];
      if (!pred) return;
      let error;
      if (plan.task === "classification") {
        const correct = String(pred.label) === String(a);
        vs.live.correct += correct ? 1 : 0;
        error = correct ? 0 : 1;
      } else {
        const diff = Math.abs(pred.value - Number(a));
        vs.live.absErr += diff;
        error = diff;
      }
      vs.live.n++;
      vs.live.window.push(error);
      if (vs.live.window.length > 500) vs.live.window.shift();
      const verdict = plan.task === "classification" ? vs.ddm.update(error) : vs.ph.update(error);
      if (verdict.drift)
        this.alert(
          s,
          "concept_drift",
          `The error stream of v${vs.version} shifted (${plan.task === "classification" ? `error rate ${round(verdict.errorRate ?? 0, 3)}` : "mean absolute error rising"}); the relationship between inputs and outcomes may have changed.`,
        );
      else if (verdict.warning)
        this.alert(
          s,
          "concept_drift_warning",
          `Error rate of v${vs.version} is rising; keep watching.`,
        );
      used++;
    });
    this.store.appendLine(ownerId, `predlog/${name}.feedback.jsonl`, {
      requestId,
      actual,
      at: Date.now(),
      version: p.version,
    });
    return { recorded: used, live: this.livePerformance(vs, plan.task) };
  }

  livePerformance(vs, task) {
    const n = vs.live.n;
    if (!n) return { labelled: 0 };
    const w = vs.live.window;
    return task === "classification"
      ? { labelled: n, accuracy: vs.live.correct / n, recentAccuracy: 1 - mean(w) }
      : { labelled: n, meanAbsoluteError: vs.live.absErr / n, recentMeanAbsoluteError: mean(w) };
  }

  monitor(ownerId, name) {
    const reg = this.registry.get(ownerId, name);
    const s = this.state(ownerId, name);
    const versions = [...s.byVersion.values()].map((vs) => {
      const lat = vs.latencies;
      let drift = null;
      try {
        const bundle = this.registry.rawBundle(ownerId, name, vs.version);
        if (vs.monitor) drift = vs.monitor.check();
        void bundle;
      } catch {
        /* version removed */
      }
      return {
        version: vs.version,
        requests: vs.requests,
        rows: vs.rows,
        errors: vs.errors,
        errorRate: vs.requests ? vs.errors / vs.requests : 0,
        latencyMs: lat.length
          ? {
              p50: quantile(lat, 0.5),
              p95: quantile(lat, 0.95),
              p99: quantile(lat, 0.99),
              mean: mean(lat),
            }
          : null,
        live: this.livePerformance(vs, reg.task),
        drift,
        shadow: vs.shadow.compared
          ? {
              compared: vs.shadow.compared,
              disagreementRate: vs.shadow.disagreements / vs.shadow.compared,
              meanAbsDiff: vs.shadow.meanAbsDiff,
            }
          : null,
      };
    });
    return {
      name,
      routing: s.routing,
      totals: {
        requests: s.requests,
        rows: s.rows,
        errors: s.errors,
        uptimeSec: Math.round((Date.now() - s.startedAt) / 1000),
      },
      versions,
      alerts: s.alerts.slice(-20).reverse(),
    };
  }

  recentLog(ownerId, name, limit = 100) {
    this.registry.get(ownerId, name);
    return this.store.readLines(ownerId, `predlog/${name}.jsonl`, { limit, tail: true }).reverse();
  }

  // What a client must send: the raw input fields, their types and the categories / ranges seen in training.
  schema(ownerId, name, version = null) {
    const v = version ?? this.registry.resolve(ownerId, name, { stage: "production" }) ?? null;
    const bundle = this.registry.rawBundle(ownerId, name, v);
    const plan = bundle.plan;
    return {
      name,
      version: v,
      task: plan.task,
      target: plan.target,
      classes: plan.classes,
      inputs: plan.columns.map((c) => ({
        name: c.name,
        kind: c.kind,
        type: plan.inputSchema[c.name],
        ...(c.kind === "onehot" || c.kind === "ordinal"
          ? { categories: c.categories, allowsOther: !!c.other }
          : {}),
        ...(plan.baseline.numeric[c.name]
          ? {
              trainingRange: [plan.baseline.numeric[c.name].min, plan.baseline.numeric[c.name].max],
              trainingMean: plan.baseline.numeric[c.name].mean,
            }
          : {}),
      })),
      example: Object.fromEntries(
        plan.columns.map((c) => [
          c.name,
          c.kind === "onehot" || c.kind === "ordinal"
            ? c.categories[0]
            : c.kind === "boolean"
              ? true
              : (plan.baseline.numeric[c.name]?.mean ?? 0),
        ]),
      ),
    };
  }

  forget(ownerId, name) {
    this.states.delete(`${ownerId}/${name}`);
    this.routingColl(ownerId).del(name);
  }
}
