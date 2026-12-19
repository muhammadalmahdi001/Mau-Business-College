// Verifies the numerical foundation against known values and finite differences.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Rng } from "../rng.mjs";
import * as S from "../special.mjs";
import * as L from "../linalg.mjs";
import * as T from "../tensor.mjs";
import * as NN from "../layers.mjs";
import * as O from "../optim.mjs";
import { f64ToB64, b64ToF64, hashOf, canonical } from "../codec.mjs";

const close = (a, b, tol = 1e-6, msg = "") =>
  assert.ok(Math.abs(a - b) <= tol, `${msg} expected ${b}, got ${a} (tol ${tol})`);

test("RNG is reproducible, forks differ, and moments match the distributions", () => {
  const a = new Rng("seed-1");
  const b = new Rng("seed-1");
  assert.deepEqual(
    Array.from({ length: 5 }, () => a.random()),
    Array.from({ length: 5 }, () => b.random()),
  );
  assert.notEqual(new Rng("seed-2").random(), new Rng("seed-1").random());
  const r = new Rng("moments");
  const xs = Array.from({ length: 40000 }, () => r.norm(3, 2));
  close(L.mean(xs), 3, 0.05, "normal mean");
  close(L.std(xs), 2, 0.05, "normal sd");
  const g = Array.from({ length: 30000 }, () => r.gamma(4, 0.5));
  close(L.mean(g), 2, 0.05, "gamma mean");
  const be = Array.from({ length: 30000 }, () => r.beta(2, 5));
  close(L.mean(be), 2 / 7, 0.01, "beta mean");
  const po = Array.from({ length: 30000 }, () => r.poisson(4));
  close(L.mean(po), 4, 0.08, "poisson mean");
  const s = r.sample(1000, 50);
  assert.equal(new Set(s).size, 50);
  assert.ok(s.every((i) => i >= 0 && i < 1000));
  const perm = r.permutation(100);
  assert.deepEqual(
    Array.from(perm).sort((x, y) => x - y),
    Array.from({ length: 100 }, (_, i) => i),
  );
  const st = r.state();
  const next = r.random();
  r.setState(st);
  assert.equal(r.random(), next);
});

test("special functions match reference values", () => {
  close(S.lgamma(5), Math.log(24), 1e-9);
  close(S.lgamma(0.5), Math.log(Math.sqrt(Math.PI)), 1e-9);
  close(S.ncdf(1.96), 0.9750021, 1e-6);
  close(S.ncdf(0), 0.5, 1e-12);
  close(S.ninv(0.975), 1.959964, 1e-5);
  close(S.ninv(0.001), -3.090232, 1e-4);
  close(S.erf(1), 0.8427007929, 1e-9);
  close(S.tcdf(2.0, 10), 0.963306, 1e-5);
  close(S.tinv(0.975, 10), 2.228139, 1e-4);
  close(S.chi2sf(3.841459, 1), 0.05, 1e-5);
  close(S.chi2sf(18.307, 10), 0.05, 2e-4);
  close(S.fsf(4.964603, 1, 10), 0.05, 1e-4);
  close(S.betaI(0.4, 2, 3), 0.5248, 1e-4);
  close(S.ksSurvival(1.36), 0.049, 2e-3);
  close(S.binomTwoSided(8, 10, 0.5), 0.109375, 1e-9);
});

test("linear algebra: solvers, factorisations and decompositions", () => {
  const A = [Float64Array.of(4, 1, 0), Float64Array.of(1, 3, 1), Float64Array.of(0, 1, 2)];
  const b = Float64Array.of(1, 2, 3);
  const x = L.solve(A, b);
  const back = L.matvec(A, x);
  back.forEach((v, i) => close(v, b[i], 1e-10));
  const Lc = L.cholesky(A);
  const rec = L.matmul(Lc, L.transpose(Lc));
  rec.forEach((r, i) => r.forEach((v, j) => close(v, A[i][j], 1e-10)));
  close(L.determinant(A), 4 * (6 - 1) - 1 * (2 - 0), 1e-9);
  const inv = L.inverse(A);
  const id = L.matmul(A, inv);
  id.forEach((r, i) => r.forEach((v, j) => close(v, i === j ? 1 : 0, 1e-10)));
  const eig = L.symmetricEigen(A);
  assert.ok(eig.values[0] >= eig.values[1] && eig.values[1] >= eig.values[2]);
  eig.values.forEach((lam, k) => {
    const av = L.matvec(A, eig.vectors[k]);
    av.forEach((v, i) => close(v, lam * eig.vectors[k][i], 1e-8));
  });
  close(L.sum(eig.values), 9, 1e-9, "trace");
  const M = Array.from({ length: 6 }, (_, i) =>
    Float64Array.from({ length: 4 }, (_, j) => Math.sin(i + 1) * (j + 1) + Math.cos(i * j)),
  );
  const { U, S: sv, Vt } = L.svd(M);
  const Us = U.map((r) => r.map((v, k) => v * sv[k]));
  const R = L.matmul(Us, Vt);
  R.forEach((r, i) => r.forEach((v, j) => close(v, M[i][j], 1e-8, "svd reconstruction")));
  const { Q, R: Rr } = L.qr(M);
  const QR = L.matmul(Q, Rr);
  QR.forEach((r, i) => r.forEach((v, j) => close(v, M[i][j], 1e-8, "qr")));
  assert.throws(
    () => L.solve([Float64Array.of(1, 2), Float64Array.of(2, 4)], Float64Array.of(1, 1)),
    /singular/i,
  );
  const rs = L.randomizedSvd(M, 2, { rng: new Rng("r") });
  close(rs.S[0], sv[0], 1e-6, "randomised leading singular value");
  close(L.quantile([1, 2, 3, 4, 5], 0.5), 3);
  close(L.spearman([1, 2, 3, 4], [1, 8, 27, 64]), 1);
  close(L.pearson([1, 2, 3], [2, 4, 6]), 1);
});

test("codec: lossless numeric encoding and canonical hashing", () => {
  const a = Float64Array.of(1.5, -2.25, Math.PI, 1e-300);
  assert.deepEqual(Array.from(b64ToF64(f64ToB64(a))), Array.from(a));
  assert.equal(hashOf({ b: 1, a: [1, 2] }), hashOf({ a: [1, 2], b: 1 }));
  assert.notEqual(hashOf({ a: 1 }), hashOf({ a: 2 }));
  assert.equal(canonical({ x: NaN }), '{"x":"__num:NaN"}');
});

const rngT = new Rng("grad");
const rand = (shape, rg = true) => T.randn(shape, rngT, 0.7, rg);

test("autograd gradients agree with finite differences for every op", () => {
  const cases = {
    "add/mul/sub/div broadcast": () => {
      const a = rand([3, 4]);
      const b = rand([4]);
      const c = rand([3, 1]);
      return [[a, b, c], () => T.mean(T.div(T.mul(T.add(a, b), c), T.addScalar(T.square(c), 1)))];
    },
    "matmul 2d": () => {
      const a = rand([3, 4]);
      const b = rand([4, 2]);
      return [[a, b], () => T.mean(T.square(T.matmul(a, b)))];
    },
    "matmul batched shared rhs": () => {
      const a = rand([2, 3, 4]);
      const b = rand([4, 5]);
      return [[a, b], () => T.sum(T.tanh(T.matmul(a, b)))];
    },
    "matmul batched both": () => {
      const a = rand([2, 2, 3, 4]);
      const b = rand([2, 2, 4, 3]);
      return [[a, b], () => T.mean(T.matmul(a, b))];
    },
    activations: () => {
      const a = rand([4, 5]);
      return [[a], () => T.sum(T.add(T.add(T.gelu(a), T.silu(a)), T.add(T.softplus(a), T.elu(a))))];
    },
    "sigmoid/tanh/exp/log/sqrt": () => {
      const a = rand([3, 3]);
      return [
        [a],
        () =>
          T.sum(
            T.add(
              T.add(T.sigmoid(a), T.tanh(a)),
              T.add(T.exp(a), T.log(T.addScalar(T.square(a), 1))),
            ),
          ),
      ];
    },
    "softmax chain": () => {
      const a = rand([3, 5]);
      const w = rand([3, 5], false);
      return [[a], () => T.sum(T.mul(T.softmax(a), w))];
    },
    logSoftmax: () => {
      const a = rand([4, 6]);
      const w = rand([4, 6], false);
      return [[a], () => T.sum(T.mul(T.logSoftmax(a), w))];
    },
    "cross entropy": () => {
      const a = rand([6, 4]);
      const y = Int32Array.of(0, 1, 2, 3, 1, 2);
      return [[a], () => T.crossEntropy(a, y, { weights: [1, 2, 1, 0.5], labelSmoothing: 0.1 })];
    },
    "cross entropy ignore": () => {
      const a = rand([5, 3]);
      const y = Int32Array.of(0, -1, 2, 1, -1);
      return [[a], () => T.crossEntropy(a, y)];
    },
    "bce with logits": () => {
      const a = rand([8, 1]);
      const y = Float64Array.of(1, 0, 1, 1, 0, 0, 1, 0);
      return [[a], () => T.bceWithLogits(a, y, 2)];
    },
    huber: () => {
      const a = rand([6]);
      const t = new T.Tensor(Float64Array.of(2, -1, 0.1, 3, -2, 0), [6]);
      return [[a], () => T.huber(a, t, 0.8)];
    },
    layernorm: () => {
      const x = rand([4, 6]);
      const g = rand([6]);
      const b = rand([6]);
      const w = rand([4, 6], false);
      return [[x, g, b], () => T.sum(T.mul(T.layerNorm(x, g, b), w))];
    },
    embedding: () => {
      const w = rand([7, 3]);
      return [[w], () => T.sum(T.square(T.embedding(w, Int32Array.of(0, 3, 3, 6, 1))))];
    },
    "permute/reshape/transpose": () => {
      const a = rand([2, 3, 4]);
      const w = rand([4, 3, 2], false);
      return [[a], () => T.sum(T.mul(T.permute(a, [2, 1, 0]), w))];
    },
    "concat/slice": () => {
      const a = rand([2, 3]);
      const b = rand([2, 2]);
      return [[a, b], () => T.sum(T.square(T.slice(T.concat([a, b], 1), 1, 1, 4)))];
    },
    "sum/mean axis": () => {
      const a = rand([3, 4, 2]);
      return [[a], () => T.sum(T.square(T.mean(T.sum(a, 1), 0)))];
    },
    "max along": () => {
      const a = rand([4, 5]);
      return [[a], () => T.sum(T.maxAlong(a, 1))];
    },
    maximum: () => {
      const a = rand([5]);
      const b = rand([5]);
      return [[a, b], () => T.sum(T.maximum(a, b))];
    },
    "mse/mae/pow/clamp": () => {
      const a = rand([6]);
      const t = rand([6], false);
      return [
        [a],
        () => T.add(T.add(T.mse(a, t), T.mae(a, t)), T.mean(T.clamp(T.pow(a, 3), -1, 1))),
      ];
    },
  };
  for (const [name, make] of Object.entries(cases)) {
    const [params, fn] = make();
    const err = T.gradCheck(fn, params, { samples: 8 });
    assert.ok(err < 2e-4, `${name}: relative gradient error ${err}`);
  }
});

test("modules: parameters, state dict round trip, attention causality, transformer gradients", () => {
  const r = new Rng("mods");
  const net = NN.mlp([3, 5, 2], { activation: "tanh", norm: "layer", rng: r });
  assert.equal(net.paramCount(), 3 * 5 + 5 + 5 + 5 + 5 * 2 + 2);
  const x = T.randn([4, 3], new Rng("x"));
  const y1 = net.forward(x).data.slice();
  const clone = NN.mlp([3, 5, 2], { activation: "tanh", norm: "layer", rng: new Rng("different") });
  clone.loadStateDict(net.stateDict());
  clone.forward(x).data.forEach((v, i) => close(v, y1[i], 1e-12));
  assert.throws(
    () => NN.mlp([3, 6, 2]).loadStateDict(net.stateDict()),
    /mismatch|Unexpected|missing/i,
  );
  const bn = new NN.BatchNorm(3);
  const out = bn.forward(T.randn([32, 3], new Rng("bn"), 4));
  for (let j = 0; j < 3; j++) {
    const col = Array.from({ length: 32 }, (_, i) => out.data[i * 3 + j]);
    close(L.mean(col), 0, 1e-8);
    close(L.std(col, 0), 1, 1e-3);
  }
  // Causality: changing a future token must not change earlier logits.
  const gpt = new NN.GPT({
    vocab: 11,
    blockSize: 8,
    dim: 16,
    heads: 2,
    layers: 2,
    rng: new Rng("gpt"),
  });
  const a = Int32Array.of(1, 2, 3, 4, 5, 6);
  const b = Int32Array.of(1, 2, 3, 9, 5, 6);
  const la = gpt.forward(a, 1, 6).data;
  const lb = gpt.forward(b, 1, 6).data;
  for (let t = 0; t < 3; t++)
    for (let v = 0; v < 11; v++)
      close(la[t * 11 + v], lb[t * 11 + v], 1e-9, "earlier positions unaffected");
  assert.ok(Math.abs(la[3 * 11] - lb[3 * 11]) > 1e-9, "the changed position does differ");
  const small = new NN.GPT({
    vocab: 5,
    blockSize: 4,
    dim: 8,
    heads: 2,
    layers: 1,
    rng: new Rng("s"),
  });
  const err = T.gradCheck(
    () =>
      small.loss(
        Int32Array.of(0, 1, 2, 3, 1, 2, 3, 4),
        Int32Array.of(1, 2, 3, 4, 2, 3, 4, 0),
        2,
        4,
      ),
    small.parameters().slice(0, 6),
    { samples: 4 },
  );
  assert.ok(err < 5e-4, `transformer gradient error ${err}`);
  const gru = new NN.GRU(3, 4, { rng: new Rng("gru") });
  const steps = Array.from({ length: 5 }, (_, i) => T.randn([2, 3], new Rng(`s${i}`)));
  const gerr = T.gradCheck(
    () => T.mean(T.square(gru.forward(steps).at(-1))),
    gru.parameters().slice(0, 4),
    { samples: 4 },
  );
  assert.ok(gerr < 5e-4, `gru gradient error ${gerr}`);
});

test("generation: greedy is deterministic, top-k restricts the support", () => {
  const gpt = new NN.GPT({
    vocab: 9,
    blockSize: 6,
    dim: 8,
    heads: 2,
    layers: 1,
    rng: new Rng("gen"),
  });
  const g1 = gpt.generate([1, 2], 6, { temperature: 0 });
  const g2 = gpt.generate([1, 2], 6, { temperature: 0 });
  assert.deepEqual(g1, g2);
  const rng = new Rng("topk");
  const logits = [5, 4, 3, 2, 1, 0];
  const picks = new Set(
    Array.from({ length: 300 }, () =>
      NN.sampleFromLogits(logits, { temperature: 1, topK: 2, topP: 1, rng }),
    ),
  );
  assert.deepEqual([...picks].sort(), [0, 1]);
});

test("optimisers minimise a quadratic bowl; schedules and clipping behave", () => {
  for (const name of ["sgd", "adam", "adamw", "rmsprop", "adagrad", "lion"]) {
    const w = T.tensor([3, -2], [2], true);
    const opt = O.makeOptimizer(name, [w], {
      lr: name === "sgd" ? 0.1 : name === "lion" ? 0.01 : 0.2,
      ...(name === "sgd" ? { momentum: 0.8, nesterov: true } : {}),
    });
    for (let i = 0; i < (name === "lion" ? 800 : 300); i++) {
      const loss = T.sum(T.square(w));
      opt.zeroGrad();
      loss.backward();
      opt.step();
    }
    assert.ok(Math.hypot(w.data[0], w.data[1]) < 0.15, `${name} ended at ${Array.from(w.data)}`);
  }
  const cos = O.makeSchedule({
    type: "cosine",
    baseLr: 1,
    totalSteps: 100,
    warmupSteps: 10,
    minLrRatio: 0.1,
  });
  assert.ok(cos(0) < cos(9) && close(cos(9), 1, 1e-9) === undefined);
  close(cos(100), 0.1, 1e-9);
  const one = O.makeSchedule({ type: "onecycle", baseLr: 0.1, totalSteps: 100, maxLrRatio: 10 });
  assert.ok(one(30) > one(0) && one(30) > one(99));
  const cyc = O.makeSchedule({ type: "cyclic", baseLr: 1, stepSize: 10, maxLrRatio: 3 });
  close(cyc(0), 1, 1e-9);
  close(cyc(10), 3, 1e-9);
  close(cyc(20), 1, 1e-9);
  const p = T.tensor([0, 0], [2], true);
  p.grad = Float64Array.of(3, 4);
  close(O.clipGradNorm([p], 1), 5, 1e-12);
  close(Math.hypot(p.grad[0], p.grad[1]), 1, 1e-9);
  const plateau = new O.ReduceOnPlateau({ patience: 2, factor: 0.5 });
  let lr = 1;
  for (const v of [1, 0.9, 0.95, 0.95, 0.95, 0.95]) lr = plateau.step(v, lr);
  assert.equal(lr, 0.5);
  const w = T.tensor([5], [1], true);
  const ema = new O.EMA([w], 0.5);
  w.data[0] = 1;
  ema.update();
  close(ema.shadow[0][0], 3, 1e-12);
  ema.applyShadow();
  close(w.data[0], 3, 1e-12);
  ema.restore();
  close(w.data[0], 1, 1e-12);
});

test("L-BFGS, Nelder-Mead and golden section find known minima", () => {
  const rosen = (x) => ({
    f: (1 - x[0]) ** 2 + 100 * (x[1] - x[0] ** 2) ** 2,
    g: Float64Array.of(-2 * (1 - x[0]) - 400 * x[0] * (x[1] - x[0] ** 2), 200 * (x[1] - x[0] ** 2)),
  });
  const r = O.lbfgs(rosen, Float64Array.of(-1.2, 1), { maxIter: 500, gtol: 1e-8 });
  close(r.x[0], 1, 1e-4);
  close(r.x[1], 1, 1e-4);
  const nm = O.nelderMead((v) => (v[0] - 2) ** 2 + (v[1] + 1) ** 2 + 3, [0, 0], { maxIter: 500 });
  close(nm.x[0], 2, 1e-3);
  close(nm.x[1], -1, 1e-3);
  close(nm.f, 3, 1e-5);
  const bounded = O.nelderMead((v) => (v[0] - 5) ** 2, [0.5], { lo: [0], hi: [1], maxIter: 200 });
  close(bounded.x[0], 1, 1e-6);
  close(O.goldenSection((x) => (x - 1.5) ** 2, 0, 4, 1e-8).x, 1.5, 1e-5);
});
