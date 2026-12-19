// AutoML under a time budget: baseline, a cross-validated leaderboard of every applicable algorithm, TPE tuning of
// the leaders, then a Caruana greedy ensemble (forward selection with replacement on out-of-fold predictions)
// and optional stacking. The result is a servable ensemble estimator with a full audit trail of what was tried.
import { Rng } from "./rng.mjs";
import { Estimator, loadEstimator, ALGORITHMS } from "./models.mjs";
import { crossValidate, hyperSearch, scoreOof, subsetData } from "./validation.mjs";
import { isHigherBetter, oriented, defaultMetric } from "./metrics.mjs";
import { LogisticRegression, LinearModel } from "./linear.mjs";
import { argmax, round } from "./linalg.mjs";
import { DataError } from "./dataset.mjs";

export class EnsembleModel {
  constructor(task, members, { nClasses = 0, meta = null } = {}) {
    this.task = task;
    this.members = members;
    this.nClasses = nClasses;
    this.meta = meta;
    this.type = "ensemble";
    this.algorithm = "ensemble";
  }

  memberProba(X) {
    return this.members.map((m) => m.estimator.predictProba(X));
  }

  predictProba(X) {
    const parts = this.memberProba(X);
    if (this.meta) {
      const feats = X.map((_, i) => Float64Array.from(parts.flatMap((p) => Array.from(p[i]))));
      return this.meta.predictProba(feats);
    }
    const out = X.map(() => new Float64Array(this.nClasses));
    this.members.forEach((m, k) =>
      X.forEach((_, i) => {
        for (let c = 0; c < this.nClasses; c++) out[i][c] += m.weight * parts[k][i][c];
      }),
    );
    return out;
  }

  predictValues(X) {
    if (this.meta) {
      const feats = X.map((_, i) =>
        Float64Array.from(this.members.map((m) => m.estimator.predictValues(X)[i])),
      );
      return this.meta.predict(feats);
    }
    const parts = this.members.map((m) => m.estimator.predictValues(X));
    return X.map((_, i) => this.members.reduce((s, m, k) => s + m.weight * parts[k][i], 0));
  }

  predictLabels(X) {
    return this.task === "classification"
      ? Int32Array.from(this.predictProba(X), (p) => argmax(p))
      : this.predictValues(X);
  }
  predict(X) {
    return this.predictLabels(X);
  }

  evaluate(X, labels = null) {
    if (this.task === "regression") return { value: Array.from(this.predictValues(X)) };
    const proba = this.predictProba(X);
    return {
      label: Int32Array.from(proba, (p) => argmax(p)),
      proba,
      labels: labels || Array.from({ length: this.nClasses }, (_, k) => k),
    };
  }

  importance() {
    const total = this.members.map((m) => m.estimator.importance()).filter(Boolean);
    if (!total.length) return null;
    const d = total[0].length;
    const acc = new Float64Array(d);
    this.members.forEach((m) => {
      const imp = m.estimator.importance();
      if (imp) for (let j = 0; j < d; j++) acc[j] += m.weight * imp[j];
    });
    const s = acc.reduce((a, v) => a + v, 0) || 1;
    return Array.from(acc, (v) => v / s);
  }

  toJSON() {
    return {
      algorithm: "ensemble",
      task: this.task,
      nClasses: this.nClasses,
      model: {
        type: "ensemble",
        members: this.members.map((m) => ({
          weight: m.weight,
          label: m.label,
          estimator: m.estimator.toJSON(),
        })),
        meta: this.meta ? { kind: this.meta.type, model: this.meta.toJSON() } : null,
      },
    };
  }

  static fromJSON(j) {
    const members = j.model.members.map((m) => ({
      weight: m.weight,
      label: m.label,
      estimator: loadEstimator(m.estimator),
    }));
    let meta = null;
    if (j.model.meta)
      meta =
        j.model.meta.kind === "logistic"
          ? LogisticRegression.fromJSON(j.model.meta.model)
          : LinearModel.fromJSON(j.model.meta.model);
    return new EnsembleModel(j.task, members, { nClasses: j.nClasses, meta });
  }
}

// Load any servable model bundle: a single estimator or an ensemble.
export function loadServable(json) {
  return json.algorithm === "ensemble" ? EnsembleModel.fromJSON(json) : loadEstimator(json);
}

const CANDIDATES = {
  classification: ["logistic", "gnb", "lda", "knn", "tree", "forest", "gbm", "svm", "mlp"],
  regression: ["ridge", "lasso", "elasticnet", "knn", "tree", "forest", "gbm", "mlp"],
};

function applicable(algorithm, data) {
  const n = data.X.length;
  if (algorithm === "svm" && n > 2500) return false;
  if (algorithm === "knn" && n > 40000) return false;
  if (algorithm === "mlp" && n * data.X[0].length > 600000) return false;
  if (algorithm === "qda" && data.X[0].length > 40) return false;
  return true;
}

// Greedy forward selection with replacement (Caruana et al., 2004) maximising the oriented OOF metric.
export function caruanaSelect(data, oofs, metric, { rounds = 12 } = {}) {
  const higher = isHigherBetter(metric);
  const counts = new Array(oofs.length).fill(0);
  let current = null;
  let bestScore = -Infinity;
  const history = [];
  const mix = (cs) => {
    const total = cs.reduce((s, v) => s + v, 0);
    if (data.task === "classification")
      return {
        proba: oofs[0].proba.map((_, i) => {
          if (oofs.some((o, k) => cs[k] && !o.proba[i])) return null;
          const out = new Float64Array(data.nClasses);
          cs.forEach((c, k) => {
            if (c) for (let q = 0; q < out.length; q++) out[q] += (c / total) * oofs[k].proba[i][q];
          });
          return out;
        }),
      };
    return {
      value: oofs[0].value.map((_, i) =>
        cs.reduce((s, c, k) => s + (c / total) * oofs[k].value[i], 0),
      ),
    };
  };
  for (let r = 0; r < rounds; r++) {
    let pick = -1;
    let pickScore = -Infinity;
    for (let k = 0; k < oofs.length; k++) {
      const trial = counts.slice();
      trial[k]++;
      const s = oriented(metric, scoreOof(data, mix(trial), metric));
      if (s > pickScore) {
        pickScore = s;
        pick = k;
      }
    }
    if (pickScore <= bestScore + 1e-9 && r > 0) break;
    counts[pick]++;
    bestScore = pickScore;
    current = counts.slice();
    history.push({ round: r + 1, added: pick, score: higher ? bestScore : -bestScore });
  }
  const total = current.reduce((s, v) => s + v, 0);
  return {
    weights: current.map((c) => c / total),
    score: higher ? bestScore : -bestScore,
    history,
  };
}

export function autoFit(
  data,
  {
    metric = null,
    budgetMs = 60000,
    algorithms = null,
    k = 5,
    tune = true,
    tuneTop = 2,
    ensemble = true,
    stack = false,
    seed = "automl",
    onEvent = null,
    shouldStop = null,
  } = {},
) {
  const task = data.task;
  const m = metric || defaultMetric(task);
  const higher = isHigherBetter(m);
  const started = Date.now();
  const left = () => budgetMs - (Date.now() - started);
  const emit = (e) => onEvent?.({ elapsedMs: Date.now() - started, ...e });
  const names = (algorithms || CANDIDATES[task]).filter(
    (a) => ALGORITHMS[a] && ALGORITHMS[a].tasks.includes(task) && applicable(a, data),
  );
  if (!names.length) throw new DataError("No applicable algorithms for this data and task");
  const board = [];
  const runs = new Map();

  const baseline = crossValidate(
    data,
    "dummy",
    {},
    { k, metrics: [m], seed: `${seed}/dummy`, keepOof: false },
  );
  emit({ type: "baseline", metric: m, score: baseline.summary[m].mean });
  const baseScore = baseline.summary[m].mean;

  for (const algo of names) {
    if (shouldStop?.() || left() <= 0) {
      emit({
        type: "skipped",
        algorithm: algo,
        reason: shouldStop?.() ? "cancelled" : "time budget used",
      });
      continue;
    }
    try {
      const cv = crossValidate(
        data,
        algo,
        {},
        { k, metrics: [m], seed: `${seed}/${algo}`, shouldStop },
      );
      const row = {
        label: algo,
        algorithm: algo,
        params: {},
        score: cv.summary[m].mean,
        std: cv.summary[m].std,
        fitMs: cv.totalFitMs,
        stage: "default",
      };
      board.push(row);
      runs.set(row.label, { cv, row });
      emit({
        type: "candidate",
        ...row,
        beatsBaseline: higher ? row.score > baseScore : row.score < baseScore,
      });
    } catch (err) {
      emit({ type: "failed", algorithm: algo, error: err.message });
    }
  }
  if (!board.length)
    throw new DataError(
      shouldStop?.()
        ? "AutoML was cancelled before any model finished"
        : "Every candidate failed on this data",
    );
  const sortBoard = () => board.sort((a, b) => (higher ? b.score - a.score : a.score - b.score));
  sortBoard();

  if (tune && left() > budgetMs * 0.15) {
    for (const lead of board.slice(0, tuneTop).filter((r) => r.stage === "default")) {
      if (shouldStop?.() || left() <= 0) break;
      const spaceSize = Object.keys(ALGORITHMS[lead.algorithm].params).filter(
        (p) => ALGORITHMS[lead.algorithm].params[p].tune,
      ).length;
      if (!spaceSize) continue;
      const slice = Math.max(1, Math.floor(left() / (tuneTop + 1)));
      const t0 = Date.now();
      const budget = Math.max(
        6,
        Math.min(24, Math.floor(slice / Math.max(1, (lead.fitMs * 3) / k))),
      );
      emit({ type: "tuning", algorithm: lead.algorithm, trials: budget });
      const res = hyperSearch(data, lead.algorithm, {
        method: "tpe",
        budget,
        metric: m,
        k: 3,
        seed: `${seed}/tune/${lead.algorithm}`,
        shouldStop: () => shouldStop?.() || Date.now() - t0 > slice,
        onTrial: (t) =>
          emit({ type: "trial", algorithm: lead.algorithm, value: t.value, params: t.params }),
      });
      if (res.best) {
        const cv = crossValidate(data, lead.algorithm, res.best.params, {
          k,
          metrics: [m],
          seed: `${seed}/${lead.algorithm}/tuned`,
          shouldStop,
        });
        const row = {
          label: `${lead.algorithm}+tuned`,
          algorithm: lead.algorithm,
          params: res.best.params,
          score: cv.summary[m].mean,
          std: cv.summary[m].std,
          fitMs: cv.totalFitMs,
          stage: "tuned",
        };
        board.push(row);
        runs.set(row.label, { cv, row });
        emit({ type: "candidate", ...row });
      }
    }
    sortBoard();
  }

  let final = null;
  const usable = board.filter((r) => runs.get(r.label)?.cv.oof);
  if (ensemble && usable.length >= 2 && !shouldStop?.()) {
    const top = usable.slice(0, 6);
    const sel = caruanaSelect(
      data,
      top.map((r) => runs.get(r.label).cv.oof),
      m,
    );
    const chosen = top.map((r, i) => ({ r, w: sel.weights[i] })).filter((x) => x.w > 0);
    emit({
      type: "ensemble",
      members: chosen.map((c) => ({ label: c.r.label, weight: c.w })),
      oofScore: sel.score,
    });
    final = { kind: "ensemble", members: chosen, oofScore: sel.score, history: sel.history };
  }
  const best = board[0];
  const bestSingle = { kind: "single", row: best };
  const useEnsemble =
    final &&
    (higher ? final.oofScore > best.score : final.oofScore < best.score) &&
    final.members.length > 1;
  const choice = useEnsemble ? final : bestSingle;

  // Fit the chosen model(s) on all the data.
  let model;
  if (choice.kind === "ensemble") {
    const members = choice.members.map(({ r, w }) => ({
      label: r.label,
      weight: w,
      estimator: new Estimator(r.algorithm, task, r.params, `${seed}/final/${r.label}`).fit(
        data.X,
        data.y,
        { nClasses: data.nClasses, sampleWeight: data.sampleWeight },
      ),
    }));
    model = new EnsembleModel(task, members, { nClasses: data.nClasses });
    if (stack && task === "classification" && usable.length >= 2) {
      const top = usable.slice(0, 4);
      const feats = data.X.map((_, i) =>
        Float64Array.from(
          top.flatMap((r) =>
            Array.from(runs.get(r.label).cv.oof.proba[i] || new Float64Array(data.nClasses)),
          ),
        ),
      );
      const meta = new LogisticRegression({ C: 1 }).fit(feats, data.y, { nClasses: data.nClasses });
      const stackMembers = top.map((r) => ({
        label: r.label,
        weight: 1 / top.length,
        estimator: new Estimator(r.algorithm, task, r.params, `${seed}/stack/${r.label}`).fit(
          data.X,
          data.y,
          { nClasses: data.nClasses },
        ),
      }));
      model = new EnsembleModel(task, stackMembers, { nClasses: data.nClasses, meta });
    }
  } else {
    model = new Estimator(best.algorithm, task, best.params, `${seed}/final`).fit(data.X, data.y, {
      nClasses: data.nClasses,
      sampleWeight: data.sampleWeight,
    });
  }
  emit({
    type: "final",
    choice: choice.kind,
    label: choice.kind === "single" ? best.label : "ensemble",
  });
  return {
    metric: m,
    higherIsBetter: higher,
    baseline: baseScore,
    leaderboard: board.map((r, i) => ({
      rank: i + 1,
      ...r,
      improvementOverBaseline: higher ? r.score - baseScore : baseScore - r.score,
    })),
    ensemble: final
      ? {
          members: final.members.map((c) => ({ label: c.r.label, weight: round(c.w, 4) })),
          oofScore: final.oofScore,
          selected: choice.kind === "ensemble",
          history: final.history,
        }
      : null,
    selected: choice.kind === "single" ? best.label : "ensemble",
    model,
    elapsedMs: Date.now() - started,
    notes: [
      ...(board.every((r) => (higher ? r.score <= baseScore : r.score >= baseScore))
        ? ["No candidate beat the baseline: the features may carry little signal for this target."]
        : []),
      ...(choice.kind === "ensemble"
        ? [
            "The ensemble score is measured on the same out-of-fold predictions used to pick its weights, so it is mildly optimistic. Confirm on a held-out test set.",
          ]
        : []),
    ],
  };
}

export { subsetData };
