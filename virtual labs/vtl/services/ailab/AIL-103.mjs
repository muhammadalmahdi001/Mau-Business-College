import { svc, f } from "../../core/define.mjs";
import { need, round, rng } from "../../core/util.mjs";
import { shuffle } from "../../core/lib/ml.mjs";
// CART-style classification tree (Gini impurity, numeric thresholds).
const gini = (y) => {
  const c = {};
  y.forEach((v) => (c[v] = (c[v] || 0) + 1));
  return 1 - Object.values(c).reduce((s, n) => s + (n / y.length) ** 2, 0);
};
const major = (y) => {
  const c = {};
  y.forEach((v) => (c[v] = (c[v] || 0) + 1));
  return Object.entries(c).sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(b[0]))[0][0];
};
function grow(X, y, idx, depth, o, imp) {
  const ys = idx.map((k) => y[k]),
    g = gini(ys);
  if (depth >= o.maxDepth || idx.length < o.minSamples || g === 0)
    return { leaf: true, label: major(ys), n: idx.length, gini: round(g, 3) };
  let best = null;
  for (let j = 0; j < X[0].length; j++) {
    const vals = [...new Set(idx.map((k) => X[k][j]))].sort((a, b) => a - b);
    for (let v = 0; v + 1 < vals.length; v++) {
      const t = (vals[v] + vals[v + 1]) / 2,
        L = idx.filter((k) => X[k][j] <= t),
        R = idx.filter((k) => X[k][j] > t);
      if (L.length < o.minLeaf || R.length < o.minLeaf) continue;
      const gain =
        g -
        (L.length / idx.length) * gini(L.map((k) => y[k])) -
        (R.length / idx.length) * gini(R.map((k) => y[k]));
      if (!best || gain > best.gain) best = { j, t, gain, L, R };
    }
  }
  if (!best || best.gain < 1e-9)
    return { leaf: true, label: major(ys), n: idx.length, gini: round(g, 3) };
  imp[best.j] += best.gain * idx.length;
  return {
    feature: best.j,
    threshold: round(best.t, 3),
    gain: round(best.gain, 4),
    n: idx.length,
    left: grow(X, y, best.L, depth + 1, o, imp),
    right: grow(X, y, best.R, depth + 1, o, imp),
  };
}
const predict = (n, x) =>
    n.leaf ? n.label : predict(x[n.feature] <= n.threshold ? n.left : n.right, x),
  show = (n, names, pad = "") =>
    n.leaf
      ? `${pad}-> ${n.label} (n=${n.n}, gini=${n.gini})\n`
      : `${pad}if ${names[n.feature]} <= ${n.threshold}:  [n=${n.n}, gain=${n.gain}]\n${show(n.left, names, pad + "  ")}${pad}else:\n${show(n.right, names, pad + "  ")}`,
  size = (n) => (n.leaf ? 1 : 1 + size(n.left) + size(n.right));
export default svc({
  id: "AIL-103",
  lab: "AILAB",
  title: "Decision-tree classifier from scratch (Gini) with overfitting check",
  summary:
    "Grows a CART tree on a labelled table, prints the readable rules, reports feature importance, and compares train vs test accuracy across depths to show where the tree starts to memorise noise.",
  fields: [
    f("features", "json", ["attendance", "cat1", "assignment"]),
    f("rows", "json", []),
    f("maxDepth", "number", 3),
    f("minSamples", "number", 6),
    f("minLeaf", "number", 2),
    f("seed", "text", "tree-1"),
  ],
  run(i) {
    const names = i.features;
    let rows = i.rows;
    if (!Array.isArray(rows) || !rows.length) {
      const r = rng(i.seed);
      rows = Array.from({ length: 240 }, () => {
        const att = r.int(30, 100),
          c = r.int(10, 100),
          a = r.int(10, 100),
          s = 0.35 * att + 0.4 * c + 0.25 * a + r.norm() * 9;
        return [att, c, a, s >= 55 ? "pass" : "fail"];
      });
    }
    need(rows.length >= 20 && rows.length <= 5000, "rows 20-5000");
    need(
      rows.every((r) => r.length === names.length + 1 && r.slice(0, -1).every(Number.isFinite)),
      "each row = numeric features + label",
    );
    const order = shuffle(
        rows.map((_, k) => k),
        rng(i.seed + "x"),
      ),
      cut = Math.floor(rows.length * 0.7),
      tr = order.slice(0, cut),
      te = order.slice(cut),
      X = rows.map((r) => r.slice(0, -1)),
      y = rows.map((r) => r.at(-1)),
      o = { maxDepth: i.maxDepth, minSamples: i.minSamples, minLeaf: i.minLeaf },
      imp = Array(names.length).fill(0),
      tree = grow(X, y, tr, 0, o, imp),
      acc = (t, ids) => ids.filter((k) => predict(t, X[k]) === y[k]).length / ids.length;
    const sweep = Array.from({ length: 9 }, (_, d) => {
        const t = grow(X, y, tr, 0, { ...o, maxDepth: d }, Array(names.length).fill(0));
        return {
          maxDepth: d,
          leaves: size(t),
          trainAcc: round(acc(t, tr), 3),
          testAcc: round(acc(t, te), 3),
          gap: round(acc(t, tr) - acc(t, te), 3),
        };
      }),
      bestD = [...sweep].sort((a, b) => b.testAcc - a.testAcc || a.maxDepth - b.maxDepth)[0],
      tot = imp.reduce((a, b) => a + b, 0) || 1;
    return {
      rules: show(tree, names),
      leaves: size(tree),
      trainAccuracy: round(acc(tree, tr), 3),
      testAccuracy: round(acc(tree, te), 3),
      featureImportance: names
        .map((n, k) => ({ feature: n, importancePct: round((imp[k] / tot) * 100, 1) }))
        .sort((a, b) => b.importancePct - a.importancePct),
      depthSweep: sweep,
      bestDepthByTest: bestD.maxDepth,
      overfitting:
        sweep.at(-1).gap > 0.08
          ? `Deep trees memorise: at depth ${sweep.at(-1).maxDepth} train beats test by ${sweep.at(-1).gap}`
          : "little overfitting visible",
      caution:
        "Choosing depth by test accuracy leaks the test set: use a separate validation set or cross-validation (AIL-109).",
    };
  },
});
