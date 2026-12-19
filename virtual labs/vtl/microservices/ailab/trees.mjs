// Tree models built from scratch: CART (classification and regression, cost-complexity pruning, rule export),
// random forests with out-of-bag estimates, gradient boosting with second-order (XGBoost-style) trees and early
// stopping, and isolation forests for anomaly detection.
import { Rng } from "./rng.mjs";
import { mean, median, argmax, softmax, sigmoid, round } from "./linalg.mjs";
import { f64ToB64, b64ToF64, i32ToB64, b64ToI32 } from "./codec.mjs";
import { DataError } from "./dataset.mjs";

// ---------------------------------------------------------------------------------------------
// Flat tree storage shared by every tree model
// ---------------------------------------------------------------------------------------------
export class TreeStore {
  constructor(valueDim = 1) {
    this.valueDim = valueDim;
    this.feature = [];
    this.threshold = [];
    this.left = [];
    this.right = [];
    this.value = [];
    this.weight = [];
    this.impurity = [];
  }

  addNode({ value, weight = 0, impurity = 0 }) {
    const id = this.feature.length;
    this.feature.push(-1);
    this.threshold.push(0);
    this.left.push(-1);
    this.right.push(-1);
    for (let k = 0; k < this.valueDim; k++) this.value.push(value[k]);
    this.weight.push(weight);
    this.impurity.push(impurity);
    return id;
  }

  setSplit(id, feature, threshold, left, right) {
    this.feature[id] = feature;
    this.threshold[id] = threshold;
    this.left[id] = left;
    this.right[id] = right;
  }

  get size() {
    return this.feature.length;
  }
  isLeaf(id) {
    return this.left[id] === -1;
  }

  leafOf(row) {
    let n = 0;
    while (this.left[n] !== -1)
      n = row[this.feature[n]] <= this.threshold[n] ? this.left[n] : this.right[n];
    return n;
  }

  valueAt(id) {
    return this.value.slice(id * this.valueDim, (id + 1) * this.valueDim);
  }

  depth() {
    let best = 0;
    const stack = [[0, 0]];
    while (stack.length) {
      const [n, d] = stack.pop();
      best = Math.max(best, d);
      if (this.left[n] !== -1) {
        stack.push([this.left[n], d + 1], [this.right[n], d + 1]);
      }
    }
    return best;
  }

  leafCount() {
    let c = 0;
    const stack = [0];
    while (stack.length) {
      const n = stack.pop();
      if (this.left[n] === -1) c++;
      else stack.push(this.left[n], this.right[n]);
    }
    return c;
  }

  toJSON() {
    return {
      valueDim: this.valueDim,
      feature: i32ToB64(this.feature),
      threshold: f64ToB64(this.threshold),
      left: i32ToB64(this.left),
      right: i32ToB64(this.right),
      value: f64ToB64(this.value),
      weight: f64ToB64(this.weight),
      impurity: f64ToB64(this.impurity),
    };
  }

  static fromJSON(j) {
    const t = new TreeStore(j.valueDim);
    t.feature = Array.from(b64ToI32(j.feature));
    t.threshold = Array.from(b64ToF64(j.threshold));
    t.left = Array.from(b64ToI32(j.left));
    t.right = Array.from(b64ToI32(j.right));
    t.value = Array.from(b64ToF64(j.value));
    t.weight = Array.from(b64ToF64(j.weight));
    t.impurity = Array.from(b64ToF64(j.impurity));
    return t;
  }
}

const resolveMaxFeatures = (spec, d, task) => {
  if (spec === null || spec === undefined) return d;
  if (spec === "sqrt") return Math.max(1, Math.round(Math.sqrt(d)));
  if (spec === "log2") return Math.max(1, Math.round(Math.log2(d)));
  if (spec === "third") return Math.max(1, Math.round(d / 3));
  if (spec === "auto")
    return task === "classification"
      ? Math.max(1, Math.round(Math.sqrt(d)))
      : Math.max(1, Math.round(d / 3));
  if (spec > 0 && spec <= 1) return Math.max(1, Math.round(spec * d));
  return Math.min(d, Math.max(1, Math.floor(spec)));
};

// ---------------------------------------------------------------------------------------------
// CART
// ---------------------------------------------------------------------------------------------
export class DecisionTree {
  constructor({
    task = "classification",
    criterion = null,
    maxDepth = null,
    minSamplesSplit = 2,
    minSamplesLeaf = 1,
    maxFeatures = null,
    minImpurityDecrease = 0,
    ccpAlpha = 0,
    classWeight = null,
    seed = "tree",
  } = {}) {
    this.task = task;
    this.criterion = criterion || (task === "classification" ? "gini" : "mse");
    if (task === "classification" && !["gini", "entropy"].includes(this.criterion))
      throw new DataError("criterion must be gini or entropy for classification");
    if (task === "regression" && this.criterion !== "mse")
      throw new DataError("criterion must be mse for regression");
    Object.assign(this, {
      maxDepth: maxDepth ?? 30,
      minSamplesSplit,
      minSamplesLeaf,
      maxFeatures,
      minImpurityDecrease,
      ccpAlpha,
      classWeight,
    });
    this.rng = new Rng(seed);
    this.type = "tree";
  }

  impurityOf(counts, total) {
    if (this.criterion === "gini") {
      let s = 0;
      for (const c of counts) s += (c / total) ** 2;
      return 1 - s;
    }
    let e = 0;
    for (const c of counts) if (c > 0) e -= (c / total) * Math.log2(c / total);
    return e;
  }

  fit(X, y, { sampleWeight = null, nClasses = null, onProgress = null } = {}) {
    const n = X.length;
    const d = X[0].length;
    this.nFeatures = d;
    this.nClasses = this.task === "classification" ? nClasses || Math.max(...y) + 1 : 0;
    const K = this.nClasses;
    const w = new Float64Array(n).fill(1);
    if (sampleWeight) for (let i = 0; i < n; i++) w[i] = sampleWeight[i];
    if (this.task === "classification" && this.classWeight === "balanced") {
      const counts = new Array(K).fill(0);
      for (let i = 0; i < n; i++) counts[y[i]] += w[i];
      for (let i = 0; i < n; i++) w[i] *= w.reduce((s, v) => s + v, 0) / (K * (counts[y[i]] || 1));
    }
    const mtry = resolveMaxFeatures(this.maxFeatures, d, this.task);
    const store = new TreeStore(this.task === "classification" ? K : 1);
    const active = [];
    for (let i = 0; i < n; i++) if (w[i] > 0) active.push(i);
    const totalW = active.reduce((s, i) => s + w[i], 0);
    this.totalWeight = totalW;
    this.importanceRaw = new Float64Array(d);
    const stats = (idx) => {
      if (this.task === "classification") {
        const counts = new Float64Array(K);
        let tw = 0;
        for (const i of idx) {
          counts[y[i]] += w[i];
          tw += w[i];
        }
        const dist = counts.map((c) => c / (tw || 1));
        return { value: dist, weight: tw, impurity: this.impurityOf(counts, tw || 1), counts };
      }
      let sw = 0;
      let sy = 0;
      let syy = 0;
      for (const i of idx) {
        sw += w[i];
        sy += w[i] * y[i];
        syy += w[i] * y[i] * y[i];
      }
      const m = sy / (sw || 1);
      return {
        value: [m],
        weight: sw,
        impurity: Math.max(0, syy / (sw || 1) - m * m),
        sumY: sy,
        sumYY: syy,
      };
    };
    const rootIdx = Int32Array.from(active);
    const rs = stats(rootIdx);
    const root = store.addNode(rs);
    const stack = [{ id: root, idx: rootIdx, depth: 0, st: rs }];
    let built = 0;
    while (stack.length) {
      const { id, idx, depth, st } = stack.pop();
      built++;
      if (onProgress && built % 200 === 0) onProgress({ nodes: built });
      if (
        depth >= this.maxDepth ||
        idx.length < this.minSamplesSplit ||
        idx.length < 2 * this.minSamplesLeaf ||
        st.impurity <= 1e-14
      )
        continue;
      const feats = mtry >= d ? Array.from({ length: d }, (_, j) => j) : this.rng.sample(d, mtry);
      const best = this.bestSplit(X, y, w, idx, feats, st);
      if (!best) continue;
      if (best.decrease / totalW < this.minImpurityDecrease) continue;
      const leftIdx = [];
      const rightIdx = [];
      for (const i of idx) (X[i][best.feature] <= best.threshold ? leftIdx : rightIdx).push(i);
      if (!leftIdx.length || !rightIdx.length) continue;
      const li = Int32Array.from(leftIdx);
      const ri = Int32Array.from(rightIdx);
      const ls = stats(li);
      const rsx = stats(ri);
      const L = store.addNode(ls);
      const R = store.addNode(rsx);
      store.setSplit(id, best.feature, best.threshold, L, R);
      this.importanceRaw[best.feature] += best.decrease;
      stack.push(
        { id: R, idx: ri, depth: depth + 1, st: rsx },
        { id: L, idx: li, depth: depth + 1, st: ls },
      );
    }
    this.store = store;
    if (this.ccpAlpha > 0) this.prune(this.ccpAlpha);
    return this;
  }

  bestSplit(X, y, w, idx, feats, st) {
    const K = this.nClasses;
    const minLeaf = this.minSamplesLeaf;
    let best = null;
    const n = idx.length;
    const order = new Int32Array(n);
    for (const f of feats) {
      for (let k = 0; k < n; k++) order[k] = idx[k];
      order.sort((a, b) => X[a][f] - X[b][f]);
      if (X[order[0]][f] === X[order[n - 1]][f]) continue;
      if (this.task === "classification") {
        const left = new Float64Array(K);
        const right = Float64Array.from(st.counts);
        let wl = 0;
        let wr = st.weight;
        for (let k = 0; k < n - 1; k++) {
          const i = order[k];
          left[y[i]] += w[i];
          right[y[i]] -= w[i];
          wl += w[i];
          wr -= w[i];
          const v = X[i][f];
          const next = X[order[k + 1]][f];
          if (v === next || k + 1 < minLeaf || n - k - 1 < minLeaf) continue;
          const decrease =
            st.weight * st.impurity -
            wl * this.impurityOf(left, wl) -
            wr * this.impurityOf(right, wr);
          if (!best || decrease > best.decrease + 1e-12)
            best = {
              feature: f,
              threshold: v + (next - v) / 2 === next ? v : v + (next - v) / 2,
              decrease,
            };
        }
      } else {
        let sl = 0;
        let sll = 0;
        let wl = 0;
        let sr = st.sumY;
        let srr = st.sumYY;
        let wr = st.weight;
        for (let k = 0; k < n - 1; k++) {
          const i = order[k];
          const wy = w[i] * y[i];
          sl += wy;
          sll += wy * y[i];
          wl += w[i];
          sr -= wy;
          srr -= wy * y[i];
          wr -= w[i];
          const v = X[i][f];
          const next = X[order[k + 1]][f];
          if (v === next || k + 1 < minLeaf || n - k - 1 < minLeaf) continue;
          const impL = Math.max(0, sll / wl - (sl / wl) ** 2);
          const impR = Math.max(0, srr / wr - (sr / wr) ** 2);
          const decrease = st.weight * st.impurity - wl * impL - wr * impR;
          if (!best || decrease > best.decrease + 1e-12)
            best = {
              feature: f,
              threshold: v + (next - v) / 2 === next ? v : v + (next - v) / 2,
              decrease,
            };
        }
      }
    }
    return best && best.decrease > 1e-12 ? best : null;
  }

  // Cost-complexity pruning: collapse every subtree whose per-leaf impurity gain is below alpha.
  pruningPath() {
    const s = this.store;
    const total = this.totalWeight || 1;
    const alphas = [0];
    const clone = TreeStore.fromJSON(s.toJSON());
    const saved = this.store;
    this.store = clone;
    for (let guard = 0; guard < clone.size; guard++) {
      const weak = this.weakestLink();
      if (!weak) break;
      alphas.push(weak.alpha);
      this.collapse(weak.node);
    }
    this.store = saved;
    return { alphas: [...new Set(alphas.map((a) => round(a, 10)))], totalWeight: total };
  }

  subtreeStats(node) {
    const s = this.store;
    const total = this.totalWeight || 1;
    let leaves = 0;
    let risk = 0;
    const stack = [node];
    while (stack.length) {
      const n = stack.pop();
      if (s.left[n] === -1) {
        leaves++;
        risk += (s.weight[n] * s.impurity[n]) / total;
      } else stack.push(s.left[n], s.right[n]);
    }
    return { leaves, risk };
  }

  weakestLink() {
    const s = this.store;
    const total = this.totalWeight || 1;
    let best = null;
    const stack = [0];
    while (stack.length) {
      const n = stack.pop();
      if (s.left[n] === -1) continue;
      stack.push(s.left[n], s.right[n]);
      const { leaves, risk } = this.subtreeStats(n);
      const own = (s.weight[n] * s.impurity[n]) / total;
      const alpha = (own - risk) / Math.max(1, leaves - 1);
      if (!best || alpha < best.alpha - 1e-15) best = { node: n, alpha };
    }
    return best;
  }

  collapse(node) {
    this.store.left[node] = -1;
    this.store.right[node] = -1;
    this.store.feature[node] = -1;
  }

  prune(alpha) {
    for (let guard = 0; guard < this.store.size; guard++) {
      const weak = this.weakestLink();
      if (!weak || weak.alpha > alpha) break;
      this.collapse(weak.node);
    }
    return this;
  }

  predictProba(X) {
    return X.map((r) => Float64Array.from(this.store.valueAt(this.store.leafOf(r))));
  }

  predict(X) {
    if (this.task === "classification")
      return Int32Array.from(X, (r) => argmax(this.store.valueAt(this.store.leafOf(r))));
    return Array.from(X, (r) => this.store.value[this.store.leafOf(r)]);
  }

  featureImportance() {
    const total = this.importanceRaw.reduce((s, v) => s + v, 0) || 1;
    return Array.from(this.importanceRaw, (v) => v / total);
  }

  // The sequence of tests a single row goes through, with the leaf's prediction.
  decisionPath(row, featureNames = null, classes = null) {
    const s = this.store;
    const steps = [];
    let n = 0;
    while (s.left[n] !== -1) {
      const f = s.feature[n];
      const goLeft = row[f] <= s.threshold[n];
      steps.push({
        node: n,
        feature: featureNames?.[f] || `x${f}`,
        value: row[f],
        threshold: s.threshold[n],
        direction: goLeft ? "left" : "right",
        test: `${featureNames?.[f] || `x${f}`} ${goLeft ? "<=" : ">"} ${round(s.threshold[n], 4)}`,
      });
      n = goLeft ? s.left[n] : s.right[n];
    }
    const v = s.valueAt(n);
    return {
      steps,
      leaf: n,
      samples: s.weight[n],
      prediction:
        this.task === "classification"
          ? { class: classes ? classes[argmax(v)] : argmax(v), distribution: Array.from(v) }
          : { value: v[0] },
    };
  }

  toText(featureNames = null, classes = null, maxDepth = 6) {
    const s = this.store;
    const lines = [];
    const walk = (n, depth) => {
      const pad = "|   ".repeat(depth);
      if (s.left[n] === -1 || depth >= maxDepth) {
        const v = s.valueAt(n);
        lines.push(
          `${pad}-> ${this.task === "classification" ? `class ${classes ? classes[argmax(v)] : argmax(v)} (p=${round(Math.max(...v), 3)}, n=${round(s.weight[n], 1)})` : `value ${round(v[0], 4)} (n=${round(s.weight[n], 1)})`}`,
        );
        return;
      }
      const name = featureNames?.[s.feature[n]] || `x${s.feature[n]}`;
      lines.push(`${pad}if ${name} <= ${round(s.threshold[n], 4)}:`);
      walk(s.left[n], depth + 1);
      lines.push(`${pad}else:  # ${name} > ${round(s.threshold[n], 4)}`);
      walk(s.right[n], depth + 1);
    };
    walk(0, 0);
    return lines.join("\n");
  }

  get depth() {
    return this.store.depth();
  }
  get leaves() {
    return this.store.leafCount();
  }

  toJSON() {
    return {
      type: "tree",
      task: this.task,
      criterion: this.criterion,
      nFeatures: this.nFeatures,
      nClasses: this.nClasses,
      store: this.store.toJSON(),
      importance: this.featureImportance(),
    };
  }

  static fromJSON(j) {
    const t = new DecisionTree({ task: j.task, criterion: j.criterion });
    t.nFeatures = j.nFeatures;
    t.nClasses = j.nClasses;
    t.store = TreeStore.fromJSON(j.store);
    t.importanceRaw = Float64Array.from(j.importance);
    return t;
  }
}

// ---------------------------------------------------------------------------------------------
// Random forest
// ---------------------------------------------------------------------------------------------
export class RandomForest {
  constructor({
    task = "classification",
    nTrees = 100,
    maxDepth = null,
    minSamplesLeaf = 1,
    minSamplesSplit = 2,
    maxFeatures = "auto",
    bootstrap = true,
    maxSamples = 1,
    criterion = null,
    classWeight = null,
    oob = true,
    seed = "forest",
  } = {}) {
    Object.assign(this, {
      task,
      nTrees,
      maxDepth,
      minSamplesLeaf,
      minSamplesSplit,
      maxFeatures,
      bootstrap,
      maxSamples,
      criterion,
      classWeight,
      oob,
    });
    this.rng = new Rng(seed);
    this.type = "forest";
    this.trees = [];
  }

  fit(X, y, { sampleWeight = null, nClasses = null, onProgress = null, shouldStop = null } = {}) {
    const n = X.length;
    const d = X[0].length;
    this.nFeatures = d;
    this.nClasses = this.task === "classification" ? nClasses || Math.max(...y) + 1 : 0;
    const K = this.nClasses;
    this.trees = [];
    const oobSum =
      this.oob && this.bootstrap ? Array.from({ length: n }, () => new Float64Array(K || 1)) : null;
    const oobCount = oobSum ? new Int32Array(n) : null;
    const draw = Math.max(1, Math.round(n * this.maxSamples));
    this.history = [];
    for (let t = 0; t < this.nTrees; t++) {
      if (shouldStop?.()) break;
      const sub = this.rng.fork(`t${t}`);
      const w = new Float64Array(n);
      if (this.bootstrap) for (let k = 0; k < draw; k++) w[sub.int(0, n - 1)] += 1;
      else w.fill(1);
      if (sampleWeight) for (let i = 0; i < n; i++) w[i] *= sampleWeight[i];
      const tree = new DecisionTree({
        task: this.task,
        criterion: this.criterion,
        maxDepth: this.maxDepth,
        minSamplesLeaf: this.minSamplesLeaf,
        minSamplesSplit: this.minSamplesSplit,
        maxFeatures: this.maxFeatures,
        classWeight: this.classWeight,
        seed: `${this.rng.seed}/tree${t}`,
      });
      tree.fit(X, y, { sampleWeight: w, nClasses: K });
      this.trees.push(tree);
      if (oobSum) {
        for (let i = 0; i < n; i++) {
          if (w[i] > 0) continue;
          const leaf = tree.store.leafOf(X[i]);
          const v = tree.store.valueAt(leaf);
          for (let k = 0; k < v.length; k++) oobSum[i][k] += v[k];
          oobCount[i]++;
        }
      }
      if (onProgress) {
        let oobScore = null;
        if (oobSum && (t % 5 === 4 || t === this.nTrees - 1))
          oobScore = this.scoreOob(y, oobSum, oobCount);
        onProgress({ trees: t + 1, of: this.nTrees, oobScore });
        if (oobScore !== null) this.history.push({ trees: t + 1, oobScore });
      }
    }
    if (oobSum) {
      this.oobScore = this.scoreOob(y, oobSum, oobCount);
      this.oobPredictions = oobSum.map((s, i) =>
        oobCount[i] ? Float64Array.from(s, (v) => v / oobCount[i]) : null,
      );
      this.oobCoverage = oobCount.reduce((c, v) => c + (v > 0 ? 1 : 0), 0) / n;
    }
    return this;
  }

  scoreOob(y, sums, counts) {
    let ok = 0;
    let seen = 0;
    let sse = 0;
    let sy = 0;
    let syy = 0;
    for (let i = 0; i < y.length; i++) {
      if (!counts[i]) continue;
      seen++;
      if (this.task === "classification") {
        if (argmax(sums[i]) === y[i]) ok++;
      } else {
        const p = sums[i][0] / counts[i];
        sse += (y[i] - p) ** 2;
        sy += y[i];
        syy += y[i] * y[i];
      }
    }
    if (!seen) return null;
    if (this.task === "classification") return ok / seen;
    const varY = syy / seen - (sy / seen) ** 2;
    return varY > 0 ? 1 - sse / seen / varY : 0;
  }

  predictProba(X) {
    const K = this.nClasses;
    const out = X.map(() => new Float64Array(K));
    for (const tree of this.trees) {
      for (let i = 0; i < X.length; i++) {
        const v = tree.store.valueAt(tree.store.leafOf(X[i]));
        for (let k = 0; k < K; k++) out[i][k] += v[k] / this.trees.length;
      }
    }
    return out;
  }

  predict(X) {
    if (this.task === "classification")
      return Int32Array.from(this.predictProba(X), (p) => argmax(p));
    return X.map((r) => {
      let s = 0;
      for (const t of this.trees) s += t.store.value[t.store.leafOf(r)];
      return s / this.trees.length;
    });
  }

  // Spread of the individual tree predictions: a cheap uncertainty estimate for regression.
  predictWithSpread(X) {
    return X.map((r) => {
      const vals = this.trees.map((t) => t.store.value[t.store.leafOf(r)]);
      const m = mean(vals);
      const sd = Math.sqrt(vals.reduce((s, v) => s + (v - m) ** 2, 0) / vals.length);
      return { mean: m, std: sd };
    });
  }

  featureImportance() {
    const acc = new Float64Array(this.nFeatures);
    for (const t of this.trees) {
      const imp = t.featureImportance();
      for (let j = 0; j < acc.length; j++) acc[j] += imp[j] / this.trees.length;
    }
    const total = acc.reduce((s, v) => s + v, 0) || 1;
    return Array.from(acc, (v) => v / total);
  }

  toJSON() {
    return {
      type: "forest",
      task: this.task,
      nFeatures: this.nFeatures,
      nClasses: this.nClasses,
      trees: this.trees.map((t) => t.toJSON()),
      importance: this.featureImportance(),
      oobScore: this.oobScore ?? null,
    };
  }

  static fromJSON(j) {
    const f = new RandomForest({ task: j.task });
    f.nFeatures = j.nFeatures;
    f.nClasses = j.nClasses;
    f.trees = j.trees.map((t) => DecisionTree.fromJSON(t));
    f.oobScore = j.oobScore;
    return f;
  }
}

// ---------------------------------------------------------------------------------------------
// Gradient boosting with exact, level-wise, second-order trees
// ---------------------------------------------------------------------------------------------
function buildBoostTree(
  X,
  order,
  grad,
  hess,
  rows,
  { maxDepth, minChildWeight, lambda, gamma, features, minSamplesLeaf = 1 },
) {
  const n = X.length;
  const store = new TreeStore(1);
  const nodeOf = new Int32Array(n).fill(-1);
  let G0 = 0;
  let H0 = 0;
  for (const r of rows) {
    nodeOf[r] = 0;
    G0 += grad[r];
    H0 += hess[r];
  }
  const leafValue = (G, H) => -G / (H + lambda);
  const root = store.addNode({ value: [leafValue(G0, H0)], weight: H0 });
  const gains = new Float64Array(X[0].length);
  let frontier = [{ id: root, G: G0, H: H0, count: rows.length }];
  for (let depth = 0; depth < maxDepth && frontier.length; depth++) {
    const m = frontier.length;
    const pos = new Map(frontier.map((f, k) => [f.id, k]));
    const best = frontier.map(() => ({ gain: 1e-12, feature: -1, threshold: 0, GL: 0, HL: 0 }));
    const GL = new Float64Array(m);
    const HL = new Float64Array(m);
    const CL = new Int32Array(m);
    const last = new Float64Array(m);
    const seen = new Uint8Array(m);
    for (const f of features) {
      GL.fill(0);
      HL.fill(0);
      CL.fill(0);
      seen.fill(0);
      const ord = order[f];
      for (let q = 0; q < ord.length; q++) {
        const r = ord[q];
        const node = nodeOf[r];
        if (node < 0) continue;
        const k = pos.get(node);
        if (k === undefined) continue;
        const v = X[r][f];
        if (seen[k] && v !== last[k]) {
          const fr = frontier[k];
          const GR = fr.G - GL[k];
          const HR = fr.H - HL[k];
          if (
            HL[k] >= minChildWeight &&
            HR >= minChildWeight &&
            CL[k] >= minSamplesLeaf &&
            fr.count - CL[k] >= minSamplesLeaf
          ) {
            const gain =
              0.5 *
                ((GL[k] * GL[k]) / (HL[k] + lambda) +
                  (GR * GR) / (HR + lambda) -
                  (fr.G * fr.G) / (fr.H + lambda)) -
              gamma;
            if (gain > best[k].gain)
              best[k] = {
                gain,
                feature: f,
                threshold: last[k] + (v - last[k]) / 2,
                GL: GL[k],
                HL: HL[k],
              };
          }
        }
        GL[k] += grad[r];
        HL[k] += hess[r];
        CL[k]++;
        last[k] = v;
        seen[k] = 1;
      }
    }
    const next = [];
    const childOf = new Map();
    frontier.forEach((fr, k) => {
      const b = best[k];
      if (b.feature < 0) return;
      const GR = fr.G - b.GL;
      const HR = fr.H - b.HL;
      const L = store.addNode({ value: [leafValue(b.GL, b.HL)], weight: b.HL });
      const R = store.addNode({ value: [leafValue(GR, HR)], weight: HR });
      store.setSplit(fr.id, b.feature, b.threshold, L, R);
      gains[b.feature] += b.gain + gamma;
      childOf.set(fr.id, { L, R, b });
      next.push({ id: L, G: b.GL, H: b.HL, count: 0 }, { id: R, G: GR, H: HR, count: 0 });
    });
    if (!next.length) break;
    const counts = new Map(next.map((f) => [f.id, f]));
    for (const r of rows) {
      const info = childOf.get(nodeOf[r]);
      if (!info) {
        nodeOf[r] = -1;
        continue;
      }
      nodeOf[r] = X[r][info.b.feature] <= info.b.threshold ? info.L : info.R;
      counts.get(nodeOf[r]).count++;
    }
    frontier = next;
  }
  return { store, gains, nodeOf };
}

export class GradientBoosting {
  constructor({
    task = "classification",
    loss = null,
    nEstimators = 100,
    learningRate = 0.1,
    maxDepth = 3,
    minChildWeight = 1,
    minSamplesLeaf = 1,
    lambda = 1,
    gamma = 0,
    subsample = 1,
    colsample = 1,
    earlyStoppingRounds = 0,
    validationFraction = 0.15,
    huberDelta = 1,
    seed = "gbm",
  } = {}) {
    Object.assign(this, {
      task,
      nEstimators,
      learningRate,
      maxDepth,
      minChildWeight,
      minSamplesLeaf,
      lambda,
      gamma,
      subsample,
      colsample,
      earlyStoppingRounds,
      validationFraction,
      huberDelta,
    });
    this.loss = loss || (task === "classification" ? "logistic" : "squared");
    this.rng = new Rng(seed);
    this.type = "gbm";
  }

  fit(
    X,
    y,
    {
      sampleWeight = null,
      nClasses = null,
      validation = null,
      onProgress = null,
      shouldStop = null,
    } = {},
  ) {
    let n = X.length;
    const d = X[0].length;
    this.nFeatures = d;
    const K = this.task === "classification" ? nClasses || Math.max(...y) + 1 : 1;
    this.nClasses = this.task === "classification" ? K : 0;
    const multi = this.task === "classification" && K > 2;
    this.multi = multi;
    this.loss = this.task === "classification" ? (multi ? "softmax" : "logistic") : this.loss;
    let Xtr = X;
    let ytr = y;
    let wtr = sampleWeight;
    let val = validation;
    if (!val && this.earlyStoppingRounds > 0) {
      const idx = this.rng.permutation(n);
      const nv = Math.max(2, Math.round(n * this.validationFraction));
      const vIdx = Array.from(idx.subarray(0, nv));
      const tIdx = Array.from(idx.subarray(nv));
      val = { X: vIdx.map((i) => X[i]), y: Array.from(vIdx, (i) => y[i]) };
      Xtr = tIdx.map((i) => X[i]);
      ytr = Array.from(tIdx, (i) => y[i]);
      wtr = sampleWeight ? tIdx.map((i) => sampleWeight[i]) : null;
      n = Xtr.length;
    }
    const outDim = multi ? K : 1;
    // Base score (the constant model).
    this.base = new Float64Array(outDim);
    if (this.task === "regression")
      this.base[0] = this.loss === "absolute" ? median(Array.from(ytr)) : mean(Array.from(ytr));
    else if (!multi) {
      const p = Math.min(1 - 1e-6, Math.max(1e-6, mean(Array.from(ytr, (v) => (v === 1 ? 1 : 0)))));
      this.base[0] = Math.log(p / (1 - p));
    } else {
      const cnt = new Array(K).fill(0);
      for (const c of ytr) cnt[c]++;
      for (let k = 0; k < K; k++) this.base[k] = Math.log(Math.max(1, cnt[k]) / n);
    }
    const order = Array.from({ length: d }, (_, j) => {
      const o = new Int32Array(n);
      for (let i = 0; i < n; i++) o[i] = i;
      return o.sort((a, b) => Xtr[a][j] - Xtr[b][j]);
    });
    const F = Array.from({ length: n }, () => Float64Array.from(this.base));
    const Fv = val ? val.X.map(() => Float64Array.from(this.base)) : null;
    const w = wtr || new Float64Array(n).fill(1);
    this.rounds = [];
    this.gains = new Float64Array(d);
    this.history = [];
    let bestVal = Infinity;
    let bestRound = 0;
    let stale = 0;
    const grad = new Float64Array(n);
    const hess = new Float64Array(n);
    const lossOn = (Fm, yy, ww) => this.evaluateLoss(Fm, yy, ww);
    for (let r = 0; r < this.nEstimators; r++) {
      if (shouldStop?.()) break;
      const round_ = [];
      const rows = [];
      for (let i = 0; i < n; i++)
        if (this.subsample >= 1 || this.rng.random() < this.subsample) rows.push(i);
      const colCount = Math.max(1, Math.round(this.colsample * d));
      const feats =
        colCount >= d ? Array.from({ length: d }, (_, j) => j) : this.rng.sample(d, colCount);
      for (let k = 0; k < outDim; k++) {
        this.gradients(F, ytr, w, k, grad, hess, multi);
        const { store, gains, nodeOf } = buildBoostTree(Xtr, order, grad, hess, rows, {
          maxDepth: this.maxDepth,
          minChildWeight: this.minChildWeight,
          lambda: this.lambda,
          gamma: this.gamma,
          features: feats,
          minSamplesLeaf: this.minSamplesLeaf,
        });
        for (let j = 0; j < d; j++) this.gains[j] += gains[j];
        if (this.loss === "absolute") this.renewLeaves(store, Xtr, F, ytr, k, rows);
        for (let v = 0; v < store.value.length; v++) store.value[v] *= this.learningRate;
        round_.push(store);
        for (let i = 0; i < n; i++) F[i][k] += store.value[store.leafOf(Xtr[i])];
        if (Fv) for (let i = 0; i < Fv.length; i++) Fv[i][k] += store.value[store.leafOf(val.X[i])];
      }
      this.rounds.push(round_);
      const trainLoss = lossOn(F, ytr, w);
      const valLoss = Fv ? lossOn(Fv, val.y, null) : null;
      this.history.push({ round: r + 1, train: trainLoss, validation: valLoss });
      if (onProgress)
        onProgress({ round: r + 1, of: this.nEstimators, train: trainLoss, validation: valLoss });
      if (valLoss !== null && this.earlyStoppingRounds > 0) {
        if (valLoss < bestVal - 1e-9) {
          bestVal = valLoss;
          bestRound = r + 1;
          stale = 0;
        } else if (++stale >= this.earlyStoppingRounds) break;
      }
    }
    if (this.earlyStoppingRounds > 0 && bestRound > 0 && bestRound < this.rounds.length) {
      this.rounds.length = bestRound;
      this.stoppedEarly = true;
    }
    this.bestRound = this.rounds.length;
    return this;
  }

  gradients(F, y, w, k, grad, hess, multi) {
    const n = F.length;
    if (this.task === "regression") {
      for (let i = 0; i < n; i++) {
        const res = F[i][0] - y[i];
        if (this.loss === "squared") {
          grad[i] = w[i] * res;
          hess[i] = w[i];
        } else if (this.loss === "absolute") {
          grad[i] = w[i] * Math.sign(res);
          hess[i] = w[i];
        } else {
          grad[i] =
            w[i] * (Math.abs(res) <= this.huberDelta ? res : this.huberDelta * Math.sign(res));
          hess[i] = w[i] * (Math.abs(res) <= this.huberDelta ? 1 : 1e-2);
        }
      }
    } else if (!multi) {
      for (let i = 0; i < n; i++) {
        const p = sigmoid(F[i][0]);
        grad[i] = w[i] * (p - (y[i] === 1 ? 1 : 0));
        hess[i] = Math.max(w[i] * p * (1 - p), 1e-6);
      }
    } else {
      for (let i = 0; i < n; i++) {
        const p = softmax(F[i]);
        grad[i] = w[i] * (p[k] - (y[i] === k ? 1 : 0));
        hess[i] = Math.max(w[i] * 2 * p[k] * (1 - p[k]), 1e-6);
      }
    }
  }

  // Least-absolute-deviation leaves are the median residual, not the Newton step.
  renewLeaves(store, X, F, y, k, rows) {
    const buckets = new Map();
    for (const i of rows) {
      const leaf = store.leafOf(X[i]);
      if (!buckets.has(leaf)) buckets.set(leaf, []);
      buckets.get(leaf).push(y[i] - F[i][k]);
    }
    for (const [leaf, res] of buckets) store.value[leaf] = median(res);
  }

  evaluateLoss(F, y, w) {
    const n = F.length;
    let s = 0;
    let ws = 0;
    for (let i = 0; i < n; i++) {
      const wi = w ? w[i] : 1;
      ws += wi;
      if (this.task === "regression") {
        const r = F[i][0] - y[i];
        s +=
          wi *
          (this.loss === "absolute"
            ? Math.abs(r)
            : this.loss === "huber"
              ? Math.abs(r) <= this.huberDelta
                ? 0.5 * r * r
                : this.huberDelta * (Math.abs(r) - 0.5 * this.huberDelta)
              : 0.5 * r * r);
      } else if (!this.multi) {
        const p = Math.min(1 - 1e-12, Math.max(1e-12, sigmoid(F[i][0])));
        s -= wi * (y[i] === 1 ? Math.log(p) : Math.log(1 - p));
      } else {
        s -= wi * Math.log(Math.max(1e-12, softmax(F[i])[y[i]]));
      }
    }
    return s / ws;
  }

  raw(X, upTo = this.rounds.length) {
    const outDim = this.base.length;
    return X.map((r) => {
      const f = Float64Array.from(this.base);
      for (let t = 0; t < upTo; t++)
        for (let k = 0; k < outDim; k++) {
          const st = this.rounds[t][k];
          f[k] += st.value[st.leafOf(r)];
        }
      return f;
    });
  }

  predictProba(X) {
    return this.raw(X).map((f) =>
      this.multi ? softmax(f) : Float64Array.of(1 - sigmoid(f[0]), sigmoid(f[0])),
    );
  }

  predict(X) {
    if (this.task === "classification")
      return Int32Array.from(this.predictProba(X), (p) => argmax(p));
    return this.raw(X).map((f) => f[0]);
  }

  // Loss on a dataset after each boosting round: shows where over-fitting begins.
  stagedLoss(X, y) {
    const outDim = this.base.length;
    const F = X.map(() => Float64Array.from(this.base));
    const out = [];
    for (let t = 0; t < this.rounds.length; t++) {
      for (let i = 0; i < X.length; i++)
        for (let k = 0; k < outDim; k++) {
          const st = this.rounds[t][k];
          F[i][k] += st.value[st.leafOf(X[i])];
        }
      out.push(this.evaluateLoss(F, y, null));
    }
    return out;
  }

  featureImportance() {
    const total = this.gains.reduce((s, v) => s + v, 0) || 1;
    return Array.from(this.gains, (v) => v / total);
  }

  toJSON() {
    return {
      type: "gbm",
      task: this.task,
      loss: this.loss,
      multi: this.multi,
      nFeatures: this.nFeatures,
      nClasses: this.nClasses,
      base: Array.from(this.base),
      rounds: this.rounds.map((rd) => rd.map((s) => s.toJSON())),
      importance: this.featureImportance(),
      history: this.history,
    };
  }

  static fromJSON(j) {
    const g = new GradientBoosting({ task: j.task, loss: j.loss });
    g.multi = j.multi;
    g.nFeatures = j.nFeatures;
    g.nClasses = j.nClasses;
    g.base = Float64Array.from(j.base);
    g.rounds = j.rounds.map((rd) => rd.map((s) => TreeStore.fromJSON(s)));
    g.history = j.history;
    g.gains = Float64Array.from(j.importance);
    return g;
  }
}

// ---------------------------------------------------------------------------------------------
// Isolation forest
// ---------------------------------------------------------------------------------------------
const harmonic = (m) => Math.log(m) + 0.5772156649015329;
const avgPath = (n) => (n <= 1 ? 0 : n === 2 ? 1 : 2 * harmonic(n - 1) - (2 * (n - 1)) / n);

export class IsolationForest {
  constructor({ nTrees = 100, sampleSize = 256, contamination = 0.05, seed = "iforest" } = {}) {
    Object.assign(this, { nTrees, sampleSize, contamination });
    this.rng = new Rng(seed);
    this.type = "iforest";
    this.task = "anomaly";
  }

  fit(X) {
    const n = X.length;
    const d = X[0].length;
    this.nFeatures = d;
    const psi = Math.min(this.sampleSize, n);
    this.psi = psi;
    const maxDepth = Math.ceil(Math.log2(Math.max(2, psi)));
    this.trees = [];
    for (let t = 0; t < this.nTrees; t++) {
      const sample = this.rng.sample(n, psi);
      const nodes = [];
      const grow = (idx, depth) => {
        const id = nodes.length;
        nodes.push({ size: idx.length, feature: -1, threshold: 0, left: -1, right: -1 });
        if (depth >= maxDepth || idx.length <= 1) return id;
        const candidates = [];
        for (let tries = 0; tries < d * 2 && !candidates.length; tries++) {
          const f = this.rng.int(0, d - 1);
          let lo = Infinity;
          let hi = -Infinity;
          for (const i of idx) {
            const v = X[i][f];
            if (v < lo) lo = v;
            if (v > hi) hi = v;
          }
          if (hi > lo) candidates.push({ f, lo, hi });
        }
        if (!candidates.length) return id;
        const { f, lo, hi } = candidates[0];
        const thr = this.rng.uniform(lo, hi);
        const L = idx.filter((i) => X[i][f] < thr);
        const R = idx.filter((i) => X[i][f] >= thr);
        if (!L.length || !R.length) return id;
        nodes[id].feature = f;
        nodes[id].threshold = thr;
        nodes[id].left = grow(L, depth + 1);
        nodes[id].right = grow(R, depth + 1);
        return id;
      };
      grow(sample, 0);
      this.trees.push(nodes);
    }
    this.norm = avgPath(psi);
    const scores = this.scoreSamples(X);
    const sorted = Float64Array.from(scores).sort();
    this.threshold =
      sorted[Math.min(sorted.length - 1, Math.floor((1 - this.contamination) * sorted.length))];
    return this;
  }

  pathLength(row) {
    let total = 0;
    for (const nodes of this.trees) {
      let id = 0;
      let depth = 0;
      while (nodes[id].left !== -1) {
        id = row[nodes[id].feature] < nodes[id].threshold ? nodes[id].left : nodes[id].right;
        depth++;
      }
      total += depth + avgPath(nodes[id].size);
    }
    return total / this.trees.length;
  }

  // Anomaly score in (0, 1): values close to 1 are isolated quickly, i.e. anomalous.
  scoreSamples(X) {
    return Array.from(X, (r) => 2 ** (-this.pathLength(r) / this.norm));
  }
  predict(X) {
    return Int32Array.from(this.scoreSamples(X), (s) => (s >= this.threshold ? 1 : 0));
  }

  toJSON() {
    return {
      type: "iforest",
      nFeatures: this.nFeatures,
      psi: this.psi,
      norm: this.norm,
      threshold: this.threshold,
      trees: this.trees,
    };
  }

  static fromJSON(j) {
    const m = new IsolationForest();
    m.nFeatures = j.nFeatures;
    m.psi = j.psi;
    m.norm = j.norm;
    m.threshold = j.threshold;
    m.trees = j.trees;
    return m;
  }
}
