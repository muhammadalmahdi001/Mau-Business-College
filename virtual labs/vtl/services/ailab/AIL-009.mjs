import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha, csv, rng, VErr } from "../../core/util.mjs";
import { sd, median, quantile, ols, pearson } from "../../core/stats.mjs";
export default svc({
  id: "AIL-009",
  lab: "AILAB",
  title: "Classification training & evaluation (k-NN vs baseline)",
  summary:
    "Trains a real k-nearest-neighbour classifier (standardised features) on a seeded split, evaluates on held-out data with confusion matrix, precision/recall/F1 and compares with a majority-class baseline.",
  fields: [
    f(
      "csv",
      "area",
      "age,income,tenure,churn\n23,28000,1,yes\n35,52000,8,no\n41,61000,12,no\n29,34000,2,yes\n52,80000,20,no\n31,39000,3,yes\n45,70000,15,no\n27,30000,1,yes\n38,55000,9,no\n24,26000,2,yes\n49,76000,18,no\n33,41000,4,yes\n55,85000,22,no\n26,29000,1,yes\n42,64000,13,no\n30,36000,2,yes",
    ),
    f("target", "text", "churn"),
    f("k", "number", 3),
    f("testPct", "number", 30),
    f("seed", "text", "7"),
  ],
  run(i) {
    const { head, rows } = csv(i.csv),
      t = head.indexOf(i.target);
    need(t >= 0, "target column not found");
    const fx = head.map((h, k) => k).filter((k) => k !== t);
    const X = rows.map((r) => fx.map((k) => Number(r[k])));
    need(
      X.every((r) => r.every(Number.isFinite)),
      "All feature columns must be numeric",
    );
    const y = rows.map((r) => r[t]),
      classes = [...new Set(y)].sort();
    need(classes.length >= 2, "need at least 2 classes");
    const rd = rng(i.seed),
      idx = rows.map((_, k) => k).sort(() => rd() - 0.5),
      nTest = Math.max(1, Math.round((rows.length * i.testPct) / 100)),
      te = idx.slice(0, nTest),
      tr = idx.slice(nTest);
    need(tr.length >= i.k, "training set smaller than k");
    const mu = fx.map((_, c) => mean(tr.map((k) => X[k][c]))),
      s = fx.map((_, c) => sd(tr.map((k) => X[k][c])) || 1),
      z = (v) => v.map((x, c) => (x - mu[c]) / s[c]),
      Z = Object.fromEntries(tr.map((k) => [k, z(X[k])]));
    const knn = (v) => {
      const zv = z(v),
        nb = tr
          .map((k) => ({ k, d: Math.hypot(...zv.map((x, c) => x - Z[k][c])) }))
          .sort((a, b) => a.d - b.d)
          .slice(0, i.k),
        votes = {};
      nb.forEach((n) => (votes[y[n.k]] = (votes[y[n.k]] || 0) + 1 / (n.d + 1e-9)));
      return Object.entries(votes).sort((a, b) => b[1] - a[1])[0][0];
    };
    const maj = Object.entries(tr.reduce((o, k) => ((o[y[k]] = (o[y[k]] || 0) + 1), o), {})).sort(
        (a, b) => b[1] - a[1],
      )[0][0],
      pred = te.map((k) => knn(X[k])),
      cm = Object.fromEntries(
        classes.map((a) => [a, Object.fromEntries(classes.map((b) => [b, 0]))]),
      );
    te.forEach((k, j) => cm[y[k]][pred[j]]++);
    const per = classes.map((c) => {
        const tp = cm[c][c],
          fp = sum(classes.map((a) => cm[a][c])) - tp,
          fn = sum(classes.map((b) => cm[c][b])) - tp,
          p = tp + fp ? tp / (tp + fp) : 0,
          r = tp + fn ? tp / (tp + fn) : 0;
        return {
          class: c,
          support: tp + fn,
          precision: round(p, 3),
          recall: round(r, 3),
          f1: round(p + r ? (2 * p * r) / (p + r) : 0, 3),
        };
      }),
      acc = te.filter((k, j) => y[k] === pred[j]).length / te.length,
      base = te.filter((k) => y[k] === maj).length / te.length;
    return {
      trainSize: tr.length,
      testSize: te.length,
      k: i.k,
      accuracy: round(acc, 3),
      baselineMajorityClass: maj,
      baselineAccuracy: round(base, 3),
      beatsBaseline: acc > base,
      macroF1: round(mean(per.map((p) => p.f1)), 3),
      confusionMatrix: { rowsActual_colsPredicted: cm },
      perClass: per,
      caution:
        te.length < 30 ? `Only ${te.length} test rows: metrics have wide uncertainty` : undefined,
    };
  },
});
