// Multi-layer perceptron trainer on typed arrays: any depth/width, ReLU/tanh/sigmoid, softmax cross-entropy or MSE, mini-batch SGD(+momentum) or Adam,
// L2 weight decay, learning-rate schedules, early stopping with best-weights restore, a time budget and a numerical gradient check.
export class MLP {
  constructor(sizes, { act = "relu", task = "classify", rng }) {
    this.sizes = sizes;
    this.act = act;
    this.task = task;
    this.L = sizes.length - 1;
    this.W = [];
    this.b = [];
    for (let l = 0; l < this.L; l++) {
      const i = sizes[l],
        o = sizes[l + 1],
        s = act === "relu" ? Math.sqrt(2 / i) : Math.sqrt(1 / i),
        w = new Float64Array(o * i);
      for (let k = 0; k < w.length; k++) w[k] = rng.norm() * s;
      this.W.push(w);
      this.b.push(new Float64Array(o));
    }
  }
  get paramCount() {
    return this.sizes.slice(1).reduce((s, o, l) => s + o * this.sizes[l] + o, 0);
  }
  #f(x) {
    return this.act === "relu"
      ? x > 0
        ? x
        : 0
      : this.act === "tanh"
        ? Math.tanh(x)
        : 1 / (1 + Math.exp(-x));
  }
  #df(a) {
    return this.act === "relu" ? (a > 0 ? 1 : 0) : this.act === "tanh" ? 1 - a * a : a * (1 - a);
  }
  forward(X, n) {
    const A = [X];
    for (let l = 0; l < this.L; l++) {
      const i = this.sizes[l],
        o = this.sizes[l + 1],
        a = A[l],
        W = this.W[l],
        b = this.b[l],
        out = new Float64Array(n * o),
        last = l === this.L - 1;
      for (let r = 0; r < n; r++)
        for (let j = 0; j < o; j++) {
          let s = b[j];
          const wo = j * i,
            ao = r * i;
          for (let k = 0; k < i; k++) s += a[ao + k] * W[wo + k];
          out[r * o + j] = last ? s : this.#f(s);
        }
      A.push(out);
    }
    return A;
  }
  probs(logits, n) {
    const o = this.sizes[this.L],
      p = new Float64Array(n * o);
    for (let r = 0; r < n; r++) {
      let mx = -Infinity;
      for (let j = 0; j < o; j++) mx = Math.max(mx, logits[r * o + j]);
      let s = 0;
      for (let j = 0; j < o; j++) {
        const e = Math.exp(logits[r * o + j] - mx);
        p[r * o + j] = e;
        s += e;
      }
      for (let j = 0; j < o; j++) p[r * o + j] /= s;
    }
    return p;
  }
  loss(A, Y, n, wd = 0) {
    const o = this.sizes[this.L],
      out = A[this.L];
    let L = 0;
    if (this.task === "classify") {
      const p = this.probs(out, n);
      for (let r = 0; r < n; r++) L -= Math.log(Math.max(p[r * o + Y[r]], 1e-12));
      L /= n;
    } else {
      for (let k = 0; k < n * o; k++) L += (out[k] - Y[k]) ** 2;
      L /= n * o;
    }
    if (wd) {
      let s = 0;
      for (const w of this.W) for (let k = 0; k < w.length; k++) s += w[k] * w[k];
      L += 0.5 * wd * s;
    }
    return L;
  }
  grads(A, Y, n, wd = 0) {
    const o = this.sizes[this.L],
      dW = this.W.map((w) => new Float64Array(w.length)),
      db = this.b.map((b) => new Float64Array(b.length));
    let dZ = new Float64Array(n * o);
    if (this.task === "classify") {
      const p = this.probs(A[this.L], n);
      for (let r = 0; r < n; r++)
        for (let j = 0; j < o; j++) dZ[r * o + j] = (p[r * o + j] - (Y[r] === j ? 1 : 0)) / n;
    } else for (let k = 0; k < n * o; k++) dZ[k] = (2 * (A[this.L][k] - Y[k])) / (n * o);
    for (let l = this.L - 1; l >= 0; l--) {
      const i = this.sizes[l],
        oo = this.sizes[l + 1],
        a = A[l],
        W = this.W[l];
      for (let r = 0; r < n; r++)
        for (let j = 0; j < oo; j++) {
          const d = dZ[r * oo + j];
          if (!d) continue;
          db[l][j] += d;
          const wo = j * i,
            ao = r * i;
          for (let k = 0; k < i; k++) dW[l][wo + k] += d * a[ao + k];
        }
      if (wd) for (let k = 0; k < W.length; k++) dW[l][k] += wd * W[k];
      if (l > 0) {
        const nz = new Float64Array(n * i);
        for (let r = 0; r < n; r++)
          for (let j = 0; j < oo; j++) {
            const d = dZ[r * oo + j];
            if (!d) continue;
            const wo = j * i;
            for (let k = 0; k < i; k++) nz[r * i + k] += d * W[wo + k];
          }
        for (let k = 0; k < nz.length; k++) nz[k] *= this.#df(A[l][k]);
        dZ = nz;
      }
    }
    return { dW, db };
  }
  predict(X, n) {
    const A = this.forward(X, n),
      o = this.sizes[this.L];
    if (this.task !== "classify") return { values: A[this.L] };
    const p = this.probs(A[this.L], n),
      cls = new Int32Array(n);
    for (let r = 0; r < n; r++) {
      let bi = 0;
      for (let j = 1; j < o; j++) if (p[r * o + j] > p[r * o + bi]) bi = j;
      cls[r] = bi;
    }
    return { classes: cls, probs: p };
  }
  export() {
    return {
      sizes: this.sizes,
      act: this.act,
      task: this.task,
      W: this.W.map((w) => Array.from(w)),
      b: this.b.map((b) => Array.from(b)),
    };
  }
  static import(m) {
    const net = new MLP(m.sizes, { act: m.act, task: m.task, rng: { norm: () => 0 } });
    net.W = m.W.map((w) => Float64Array.from(w));
    net.b = m.b.map((b) => Float64Array.from(b));
    return net;
  }
  snapshot() {
    return { W: this.W.map((w) => w.slice()), b: this.b.map((b) => b.slice()) };
  }
  restore(s) {
    this.W = s.W.map((w) => w.slice());
    this.b = s.b.map((b) => b.slice());
  }
}
// Numerical vs analytic gradient: returns the largest relative error (should be ~1e-6 or less).
export function gradCheck(net, X, Y, n, wd = 0, eps = 1e-5) {
  const A = net.forward(X, n),
    g = net.grads(A, Y, n, wd);
  let worst = 0;
  const probe = (arr, ga, idxs) => {
    for (const k of idxs) {
      const o = arr[k];
      arr[k] = o + eps;
      const lp = net.loss(net.forward(X, n), Y, n, wd);
      arr[k] = o - eps;
      const lm = net.loss(net.forward(X, n), Y, n, wd);
      arr[k] = o;
      const num = (lp - lm) / (2 * eps),
        den = Math.max(1e-8, Math.abs(num) + Math.abs(ga[k]));
      worst = Math.max(worst, Math.abs(num - ga[k]) / den);
    }
  };
  for (let l = 0; l < net.L; l++) {
    const pick = (len) =>
      [0, Math.floor(len / 3), Math.floor(len / 2), len - 1].filter(
        (v, i, a) => a.indexOf(v) === i,
      );
    probe(net.W[l], g.dW[l], pick(net.W[l].length));
    probe(net.b[l], g.db[l], pick(net.b[l].length));
  }
  return worst;
}
export function train(net, tr, va, o, now = () => Date.now()) {
  const { X, Y, n, d } = tr,
    bs = Math.max(1, Math.min(o.batch, n)),
    params = [...net.W, ...net.b],
    st = params.map((p) => ({ m: new Float64Array(p.length), v: new Float64Array(p.length) })),
    hist = [],
    t0 = now();
  let step = 0,
    best = { loss: Infinity, snap: net.snapshot(), epoch: 0 },
    bad = 0,
    stop = "epochs",
    ep = 0;
  const idx = Array.from({ length: n }, (_, k) => k),
    nOut = net.sizes[net.L];
  for (ep = 1; ep <= o.epochs; ep++) {
    for (let k = n - 1; k > 0; k--) {
      const j = Math.floor(o.rng() * (k + 1));
      [idx[k], idx[j]] = [idx[j], idx[k]];
    }
    const lr =
      o.schedule === "cosine"
        ? o.lr * (0.05 + 0.95 * 0.5 * (1 + Math.cos((Math.PI * (ep - 1)) / o.epochs)))
        : o.schedule === "step"
          ? o.lr * 0.5 ** Math.floor((ep - 1) / Math.max(1, Math.floor(o.epochs / 4)))
          : o.lr;
    let eLoss = 0,
      seen = 0;
    for (let s = 0; s < n; s += bs) {
      const m = Math.min(bs, n - s),
        bx = new Float64Array(m * d),
        by = net.task === "classify" ? new Int32Array(m) : new Float64Array(m * nOut);
      for (let r = 0; r < m; r++) {
        const src = idx[s + r];
        for (let k = 0; k < d; k++) bx[r * d + k] = X[src * d + k];
        if (net.task === "classify") by[r] = Y[src];
        else for (let k = 0; k < nOut; k++) by[r * nOut + k] = Y[src * nOut + k];
      }
      const A = net.forward(bx, m);
      eLoss += net.loss(A, by, m) * m;
      seen += m;
      const g = net.grads(A, by, m, o.weightDecay),
        grads = [...g.dW, ...g.db];
      step++;
      params.forEach((p, q) => {
        const gr = grads[q],
          S = st[q];
        if (o.optimizer === "adam") {
          const b1 = 0.9,
            b2 = 0.999,
            c1 = 1 - b1 ** step,
            c2 = 1 - b2 ** step;
          for (let k = 0; k < p.length; k++) {
            S.m[k] = b1 * S.m[k] + (1 - b1) * gr[k];
            S.v[k] = b2 * S.v[k] + (1 - b2) * gr[k] * gr[k];
            p[k] -= (lr * (S.m[k] / c1)) / (Math.sqrt(S.v[k] / c2) + 1e-8);
          }
        } else
          for (let k = 0; k < p.length; k++) {
            S.m[k] = 0.9 * S.m[k] + gr[k];
            p[k] -= lr * S.m[k];
          }
      });
      if (!Number.isFinite(eLoss)) {
        stop = "diverged";
        break;
      }
    }
    if (stop === "diverged") break;
    const trainLoss = eLoss / seen;
    let valLoss = null,
      valAcc = null;
    if (va && va.n) {
      const A = net.forward(va.X, va.n);
      valLoss = net.loss(A, va.Y, va.n);
      if (net.task === "classify") valAcc = accuracy(net, va);
    }
    hist.push({ epoch: ep, trainLoss, valLoss, valAcc, lr });
    const track = valLoss ?? trainLoss;
    if (track < best.loss - 1e-6) {
      best = { loss: track, snap: net.snapshot(), epoch: ep };
      bad = 0;
    } else if (++bad >= o.patience) {
      stop = "early stopping";
      break;
    }
    if (now() - t0 > o.maxMillis) {
      stop = "time budget";
      break;
    }
  }
  net.restore(best.snap);
  return {
    history: hist,
    bestEpoch: best.epoch,
    epochsRun: Math.min(ep, o.epochs),
    stop,
    millis: now() - t0,
  };
}
export function accuracy(net, ds) {
  const p = net.predict(ds.X, ds.n);
  let ok = 0;
  for (let r = 0; r < ds.n; r++) if (p.classes[r] === ds.Y[r]) ok++;
  return ok / ds.n;
}
export function confusion(net, ds, k) {
  const m = Array.from({ length: k }, () => Array(k).fill(0)),
    p = net.predict(ds.X, ds.n);
  for (let r = 0; r < ds.n; r++) m[ds.Y[r]][p.classes[r]]++;
  return m;
}
