// Fairness auditing and mitigation. Group-wise confusion statistics, the standard parity criteria with significance
// tests and bootstrap intervals, intersectional groups, Kamiran-Calders reweighing (pre-processing) and group-specific
// decision thresholds (post-processing). Metrics describe model behaviour; they do not by themselves prove or
// disprove discrimination, and the report says so.
import { Rng } from "./rng.mjs";
import { mean, quantile, round } from "./linalg.mjs";
import { aucRoc } from "./metrics.mjs";
import { chi2sf } from "./special.mjs";
import { DataError } from "./dataset.mjs";

export function groupMetrics(yTrue, yPred, groups, scores = null) {
  const by = new Map();
  groups.forEach((g, i) => {
    if (!by.has(g)) by.set(g, []);
    by.get(g).push(i);
  });
  const rows = [];
  for (const [group, idx] of by) {
    let tp = 0;
    let fp = 0;
    let tn = 0;
    let fn = 0;
    for (const i of idx) {
      if (yPred[i] === 1) {
        if (yTrue[i] === 1) tp++;
        else fp++;
      } else if (yTrue[i] === 1) fn++;
      else tn++;
    }
    const n = idx.length;
    const pos = tp + fn;
    const neg = fp + tn;
    rows.push({
      group,
      n,
      baseRate: pos / n,
      selectionRate: (tp + fp) / n,
      tpr: pos ? tp / pos : null,
      fpr: neg ? fp / neg : null,
      fnr: pos ? fn / pos : null,
      ppv: tp + fp ? tp / (tp + fp) : null,
      accuracy: (tp + tn) / n,
      auc: scores
        ? aucRoc(
            idx.map((i) => yTrue[i]),
            idx.map((i) => scores[i]),
          )
        : null,
      tp,
      fp,
      tn,
      fn,
      smallSample: n < 30 || pos < 10 || neg < 10,
    });
  }
  return rows.sort((a, b) => b.n - a.n);
}

function twoProportionP(k1, n1, k2, n2) {
  const p = (k1 + k2) / (n1 + n2);
  const denom = Math.sqrt(p * (1 - p) * (1 / n1 + 1 / n2));
  if (!denom) return 1;
  const z = (k1 / n1 - k2 / n2) / denom;
  return chi2sf(z * z, 1);
}

export function fairnessReport(
  yTrue,
  yPred,
  groups,
  { scores = null, reference = null, bootstrap = 200, seed = "fair" } = {},
) {
  const rows = groupMetrics(yTrue, yPred, groups, scores);
  if (rows.length < 2) throw new DataError("Need at least two groups to compare");
  const ref = rows.find((r) => r.group === reference) || rows[0];
  const sel = rows.map((r) => r.selectionRate);
  const diffs = rows
    .filter((r) => r !== ref)
    .map((r) => {
      const d = (a, b) => (a === null || b === null ? null : a - b);
      return {
        group: r.group,
        versus: ref.group,
        demographicParityDiff: r.selectionRate - ref.selectionRate,
        selectionRatio: ref.selectionRate ? r.selectionRate / ref.selectionRate : null,
        equalOpportunityDiff: d(r.tpr, ref.tpr),
        falsePositiveRateDiff: d(r.fpr, ref.fpr),
        predictiveParityDiff: d(r.ppv, ref.ppv),
        accuracyDiff: r.accuracy - ref.accuracy,
        equalizedOddsDiff:
          r.tpr === null || ref.tpr === null || r.fpr === null || ref.fpr === null
            ? null
            : Math.max(Math.abs(r.tpr - ref.tpr), Math.abs(r.fpr - ref.fpr)),
        selectionRateP: twoProportionP(
          Math.round(r.selectionRate * r.n),
          r.n,
          Math.round(ref.selectionRate * ref.n),
          ref.n,
        ),
      };
    });
  const rng = new Rng(seed);
  const n = yTrue.length;
  const spread = [];
  for (let b = 0; b < bootstrap; b++) {
    const idx = rng.bootstrap(n);
    const sub = groupMetrics(
      Array.from(idx, (i) => yTrue[i]),
      Array.from(idx, (i) => yPred[i]),
      Array.from(idx, (i) => groups[i]),
    );
    const rates = sub.filter((r) => r.n >= 5).map((r) => r.selectionRate);
    if (rates.length >= 2) spread.push(Math.min(...rates) / (Math.max(...rates) || 1));
  }
  const minRate = Math.min(...sel);
  const maxRate = Math.max(...sel);
  const disparateImpact = maxRate ? minRate / maxRate : 1;
  const flags = [];
  if (disparateImpact < 0.8)
    flags.push({
      level: "high",
      code: "four_fifths_rule",
      message: `The lowest group selection rate is ${round(100 * disparateImpact, 1)}% of the highest; below the 80% rule of thumb.`,
    });
  for (const d of diffs) {
    if (d.equalOpportunityDiff !== null && Math.abs(d.equalOpportunityDiff) > 0.1)
      flags.push({
        level: "medium",
        code: "equal_opportunity",
        message: `True-positive rate for "${d.group}" differs from "${ref.group}" by ${round(100 * d.equalOpportunityDiff, 1)} points.`,
      });
    if (d.falsePositiveRateDiff !== null && Math.abs(d.falsePositiveRateDiff) > 0.1)
      flags.push({
        level: "medium",
        code: "false_positive_gap",
        message: `False-positive rate for "${d.group}" differs from "${ref.group}" by ${round(100 * d.falsePositiveRateDiff, 1)} points.`,
      });
  }
  for (const r of rows)
    if (r.smallSample)
      flags.push({
        level: "info",
        code: "small_group",
        message: `Group "${r.group}" is small (n = ${r.n}); its rates are uncertain.`,
      });
  return {
    reference: ref.group,
    groups: rows,
    differences: diffs,
    disparateImpact,
    disparateImpactCI: spread.length ? [quantile(spread, 0.025), quantile(spread, 0.975)] : null,
    flags,
    caveat:
      "These are statistical disparities in model outputs. Which criterion matters depends on the decision being made; several of them cannot all hold at once when base rates differ.",
  };
}

// Intersectional groups from several attribute columns, e.g. gender x region.
export function intersect(...attributes) {
  const n = attributes[0].length;
  return Array.from({ length: n }, (_, i) => attributes.map((a) => a[i]).join(" × "));
}

// Kamiran & Calders reweighing: weight(g, y) = P(g) P(y) / P(g, y), making group and label independent.
export function reweighing(groups, y) {
  const n = y.length;
  const pg = new Map();
  const py = new Map();
  const pgy = new Map();
  for (let i = 0; i < n; i++) {
    pg.set(groups[i], (pg.get(groups[i]) || 0) + 1);
    py.set(y[i], (py.get(y[i]) || 0) + 1);
    const k = `${groups[i]}|${y[i]}`;
    pgy.set(k, (pgy.get(k) || 0) + 1);
  }
  const table = {};
  for (const [k, c] of pgy) {
    const [g, label] = k.split("|");
    table[k] =
      ((pg.get(g) ?? pg.get(Number(g))) * (py.get(Number(label)) ?? py.get(label))) / (n * c);
  }
  return {
    weights: Float64Array.from({ length: n }, (_, i) => table[`${groups[i]}|${y[i]}`]),
    table,
  };
}

// Group-specific thresholds. criterion: demographic_parity | equal_opportunity | equalized_odds.
export function thresholdOptimizer(
  scores,
  y,
  groups,
  { criterion = "equal_opportunity", penalty = 2, grid = 40 } = {},
) {
  const names = [...new Set(groups)];
  const idxOf = new Map(names.map((g) => [g, []]));
  groups.forEach((g, i) => idxOf.get(g).push(i));
  const candidates = new Map(
    names.map((g) => {
      const s = idxOf
        .get(g)
        .map((i) => scores[i])
        .sort((a, b) => a - b);
      return [g, Array.from({ length: grid }, (_, k) => quantile(s, (k + 0.5) / grid))];
    }),
  );
  const stats = (g, th) => {
    let tp = 0;
    let fp = 0;
    let tn = 0;
    let fn = 0;
    for (const i of idxOf.get(g)) {
      const p = scores[i] >= th ? 1 : 0;
      if (p) {
        if (y[i] === 1) tp++;
        else fp++;
      } else if (y[i] === 1) fn++;
      else tn++;
    }
    return {
      sel: (tp + fp) / idxOf.get(g).length,
      tpr: tp + fn ? tp / (tp + fn) : 0,
      fpr: fp + tn ? fp / (fp + tn) : 0,
      correct: tp + tn,
    };
  };
  const evaluate = (ths) => {
    const per = names.map((g) => stats(g, ths[g]));
    const acc = per.reduce((s, p) => s + p.correct, 0) / y.length;
    const spread = (key) =>
      Math.max(...per.map((p) => p[key])) - Math.min(...per.map((p) => p[key]));
    const disparity =
      criterion === "demographic_parity"
        ? spread("sel")
        : criterion === "equal_opportunity"
          ? spread("tpr")
          : Math.max(spread("tpr"), spread("fpr"));
    return { loss: 1 - acc + penalty * disparity, accuracy: acc, disparity, per };
  };
  const ths = Object.fromEntries(names.map((g) => [g, 0.5]));
  let best = evaluate(ths);
  for (let pass = 0; pass < 4; pass++) {
    let improved = false;
    for (const g of names) {
      for (const c of candidates.get(g)) {
        const trial = { ...ths, [g]: c };
        const e = evaluate(trial);
        if (e.loss < best.loss - 1e-9) {
          best = e;
          ths[g] = c;
          improved = true;
        }
      }
    }
    if (!improved) break;
  }
  const before = evaluate(Object.fromEntries(names.map((g) => [g, 0.5])));
  return {
    criterion,
    thresholds: ths,
    accuracyBefore: before.accuracy,
    accuracyAfter: best.accuracy,
    disparityBefore: before.disparity,
    disparityAfter: best.disparity,
  };
}

export const applyThresholds = (scores, groups, thresholds, fallback = 0.5) =>
  Int32Array.from(scores, (s, i) => (s >= (thresholds[groups[i]] ?? fallback) ? 1 : 0));
export { mean };
