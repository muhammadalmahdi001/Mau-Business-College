import { svc, f } from "../../core/define.mjs";
import { need, rng, round } from "../../core/util.mjs";
import { lineChart } from "../../core/svg.mjs";
import { ols } from "../../core/stats.mjs";
export default svc({
  id: "AIL-101",
  lab: "AILAB",
  title: "Gradient-descent regression: learning-rate diagnostics vs closed-form OLS",
  summary:
    "Fits y = w*x + b by batch gradient descent on standardised data, plots the loss curve, detects divergence or slow convergence from the learning rate, and compares the learned line with the exact least-squares solution.",
  fields: [
    f("x", "json", []),
    f("y", "json", []),
    f("learningRate", "number", 0.1),
    f("epochs", "number", 200),
    f("seed", "text", "gd-1"),
  ],
  run(i) {
    let x = i.x,
      y = i.y;
    if (!Array.isArray(x) || !x.length) {
      const r = rng(i.seed);
      x = Array.from({ length: 60 }, () => r() * 10);
      y = x.map((v) => 3 * v + 2 + r.norm() * 2);
    }
    need(
      x.length === y.length && x.length >= 3 && x.length <= 5000,
      "x and y need the same length (3-5000)",
    );
    need(
      i.epochs >= 1 && i.epochs <= 5000 && i.learningRate > 0,
      "epochs 1-5000, learningRate > 0",
    );
    const n = x.length,
      mx = x.reduce((a, b) => a + b, 0) / n,
      sx = Math.sqrt(x.reduce((a, v) => a + (v - mx) ** 2, 0) / n) || 1,
      my = y.reduce((a, b) => a + b, 0) / n,
      sy = Math.sqrt(y.reduce((a, v) => a + (v - my) ** 2, 0) / n) || 1,
      X = x.map((v) => (v - mx) / sx),
      Y = y.map((v) => (v - my) / sy);
    let w = 0,
      b = 0;
    const loss = [];
    for (let e = 0; e < i.epochs; e++) {
      let gw = 0,
        gb = 0,
        L = 0;
      for (let k = 0; k < n; k++) {
        const err = w * X[k] + b - Y[k];
        gw += (2 / n) * err * X[k];
        gb += (2 / n) * err;
        L += (err * err) / n;
      }
      loss.push(L);
      w -= i.learningRate * gw;
      b -= i.learningRate * gb;
      if (!Number.isFinite(L) || L > 1e12) break;
    }
    const W = (w * sy) / sx,
      B = my + b * sy - W * mx,
      beta = ols(
        x.map((v) => [1, v]),
        y,
      ),
      diverged = !Number.isFinite(loss.at(-1)) || loss.at(-1) > loss[0] * 10,
      last = loss.at(-1),
      prev = loss[Math.max(0, loss.length - 11)],
      plateau = Math.abs(prev - last) < 1e-9;
    return {
      learned: { slope: round(W, 4), intercept: round(B, 4) },
      closedForm: { slope: round(beta[1], 4), intercept: round(beta[0], 4) },
      slopeGap: round(Math.abs(W - beta[1]), 6),
      finalLossStandardised: round(last, 6),
      epochsRun: loss.length,
      status: diverged
        ? "DIVERGED: learning rate too large (loss grows). Halve it."
        : plateau
          ? "CONVERGED"
          : "STILL IMPROVING: more epochs or a larger learning rate",
      rSquared: round(1 - last, 4),
      lossCurve: loss
        .filter((_, k) => k % Math.ceil(loss.length / 25) === 0)
        .map((v) => round(v, 5)),
      svg: lineChart({
        title: "Training loss (standardised MSE)",
        xs: loss.map((_, k) => k),
        series: [{ name: "loss", values: loss.map((v) => Math.min(v, 5)) }],
      }),
    };
  },
});
