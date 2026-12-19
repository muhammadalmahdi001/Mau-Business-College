import { svc, f } from "../../core/define.mjs";
import { need, round, rng } from "../../core/util.mjs";
import { solve } from "../../core/stats.mjs";
const std = (X) => {
  const d = X[0].length,
    mu = Array(d).fill(0),
    sd = Array(d).fill(0);
  X.forEach((r) => r.forEach((v, j) => (mu[j] += v / X.length)));
  X.forEach((r) => r.forEach((v, j) => (sd[j] += (v - mu[j]) ** 2 / X.length)));
  return { mu, sd: sd.map((v) => Math.sqrt(v) || 1) };
};
const soft = (z, g) => Math.sign(z) * Math.max(Math.abs(z) - g, 0);
export default svc({
  id: "AIL-201",
  lab: "AILAB",
  title: "Ridge vs lasso regression: shrinkage paths, feature selection & validation error",
  summary:
    "Fits ridge (closed form) and lasso (coordinate descent with soft-thresholding) on standardised features across a grid of penalties, shows the coefficient paths, which features the lasso drives to exactly zero, and chooses the penalty by validation error rather than training error.",
  fields: [
    f("names", "json", ["signal1", "signal2", "noise1", "noise2", "noise3"]),
    f("data", "json", []),
    f("lambdas", "json", [0, 0.01, 0.05, 0.1, 0.3, 1, 3]),
    f("seed", "text", "rl-1"),
  ],
  run(i) {
    const d = i.names.length;
    let rows = i.data;
    if (!Array.isArray(rows) || !rows.length) {
      const r = rng(i.seed);
      rows = Array.from({ length: 160 }, () => {
        const x = Array.from({ length: d }, () => r.norm());
        return [...x, 3 * x[0] + 1.5 * x[1] + 0.5 * r.norm()];
      });
    }
    need(
      rows.length >= 30 && rows.every((r) => r.length === d + 1 && r.every(Number.isFinite)),
      `data rows need ${d} features + target and >= 30 rows`,
    );
    need(
      i.lambdas.every((l) => l >= 0),
      "lambdas >= 0",
    );
    const cut = Math.floor(rows.length * 0.7),
      tr = rows.slice(0, cut),
      va = rows.slice(cut),
      s = std(tr.map((r) => r.slice(0, d))),
      my = tr.reduce((a, r) => a + r[d], 0) / tr.length,
      Z = (A) => A.map((r) => r.slice(0, d).map((v, j) => (v - s.mu[j]) / s.sd[j])),
      Xt = Z(tr),
      yt = tr.map((r) => r[d] - my),
      Xv = Z(va),
      yv = va.map((r) => r[d] - my),
      n = Xt.length;
    const mse = (X, y, b) =>
      X.reduce((a, r, k) => a + (y[k] - r.reduce((t, v, j) => t + v * b[j], 0)) ** 2, 0) / X.length;
    const ridge = (l) =>
      solve(
        Array.from({ length: d }, (_, a) =>
          Array.from(
            { length: d },
            (_, b) => Xt.reduce((t, r) => t + r[a] * r[b], 0) / n + (a === b ? l : 0),
          ),
        ),
        Array.from({ length: d }, (_, a) => Xt.reduce((t, r, k) => t + r[a] * yt[k], 0) / n),
      );
    const lasso = (l) => {
      const b = Array(d).fill(0);
      for (let it = 0; it < 500; it++) {
        let mx = 0;
        for (let j = 0; j < d; j++) {
          let rho = 0;
          for (let k = 0; k < n; k++)
            rho += Xt[k][j] * (yt[k] - Xt[k].reduce((t, v, q) => t + (q === j ? 0 : v * b[q]), 0));
          rho /= n;
          const nb = soft(rho, l);
          mx = Math.max(mx, Math.abs(nb - b[j]));
          b[j] = nb;
        }
        if (mx < 1e-9) break;
      }
      return b;
    };
    const path = i.lambdas.map((l) => {
        const R = ridge(l),
          L = lasso(l);
        return {
          lambda: l,
          ridgeCoef: Object.fromEntries(i.names.map((nm, j) => [nm, round(R[j], 3)])),
          ridgeValMse: round(mse(Xv, yv, R), 4),
          lassoCoef: Object.fromEntries(i.names.map((nm, j) => [nm, round(L[j], 3)])),
          lassoZeroed: i.names.filter((_, j) => L[j] === 0),
          lassoValMse: round(mse(Xv, yv, L), 4),
        };
      }),
      bestR = [...path].sort((a, b) => a.ridgeValMse - b.ridgeValMse)[0],
      bestL = [...path].sort((a, b) => a.lassoValMse - b.lassoValMse)[0];
    return {
      trainRows: tr.length,
      validationRows: va.length,
      path,
      bestRidgeLambda: bestR.lambda,
      bestLassoLambda: bestL.lambda,
      lassoSelected: i.names.filter((nm) => bestL.lassoCoef[nm] !== 0),
      lesson:
        "Ridge shrinks all coefficients smoothly and handles collinear features; lasso sets weak ones exactly to zero (feature selection). Pick lambda on validation data: lambda = 0 always wins on training error.",
    };
  },
});
