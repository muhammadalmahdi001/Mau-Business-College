import { svc, f } from "../../core/define.mjs";
import { need, round, rng } from "../../core/util.mjs";
import { blobs, accuracy } from "../../core/lib/ml.mjs";
export default svc({
  id: "AIL-202",
  lab: "AILAB",
  title: "Perceptron vs linear SVM (Pegasos): mistakes bound, margin & support vectors",
  summary:
    "Trains a perceptron (counting mistakes against Novikoff's R^2/gamma^2 bound when the data are separable) and a linear SVM by Pegasos stochastic sub-gradient descent on the hinge loss, then compares accuracy, geometric margin, the number of support vectors and the effect of the regularisation strength.",
  fields: [
    f("separation", "number", 4),
    f("points", "number", 120),
    f("lambda", "number", 0.001),
    f("epochs", "number", 120),
    f("seed", "text", "svm-1"),
  ],
  run(i) {
    need(
      i.points >= 20 &&
        i.points <= 2000 &&
        i.lambda > 0 &&
        i.epochs >= 1 &&
        i.epochs <= 500 &&
        i.separation > 0,
      "check ranges",
    );
    const { X, y } = blobs(i.seed, i.points, i.separation),
      Y = y.map((v) => (v ? 1 : -1)),
      r = rng(i.seed + "p"),
      n = X.length,
      R = Math.max(...X.map((x) => Math.hypot(...x, 1)));
    let w = [0, 0],
      b = 0,
      mistakes = 0,
      conv = null;
    for (let e = 0; e < i.epochs; e++) {
      let m = 0;
      for (let k = 0; k < n; k++)
        if (Y[k] * (w[0] * X[k][0] + w[1] * X[k][1] + b) <= 0) {
          w = [w[0] + Y[k] * X[k][0], w[1] + Y[k] * X[k][1]];
          b += Y[k];
          m++;
          mistakes++;
        }
      if (!m) {
        conv = e + 1;
        break;
      }
    }
    const pred = (w, b) => X.map((x) => (w[0] * x[0] + w[1] * x[1] + b > 0 ? 1 : 0)),
      pAcc = accuracy(y, pred(w, b)),
      aug = (v, c) => Math.hypot(v[0], v[1], c);
    let v = [0, 0, 0],
      t = 0,
      vs = [0, 0, 0],
      cnt = 0;
    for (let e = 0; e < i.epochs; e++)
      for (let q = 0; q < n; q++) {
        t++;
        const k = r.int(0, n - 1),
          eta = 1 / (i.lambda * t),
          xa = [X[k][0], X[k][1], 1],
          viol = Y[k] * (v[0] * xa[0] + v[1] * xa[1] + v[2]) < 1;
        v = v.map((c, j) => (1 - eta * i.lambda) * c + (viol ? eta * Y[k] * xa[j] : 0));
        const nrm = Math.hypot(...v),
          cap = 1 / Math.sqrt(i.lambda);
        if (nrm > cap) v = v.map((c) => (c * cap) / nrm);
        if (e >= i.epochs / 2) {
          vs = vs.map((c, j) => c + v[j]);
          cnt++;
        }
      }
    v = vs.map((c) => c / cnt);
    const sw = [v[0], v[1]],
      sb = v[2],
      mg = (w, b) =>
        Math.min(
          ...X.map(
            (x, k) => (Y[k] * (w[0] * x[0] + w[1] * x[1] + b)) / (Math.hypot(w[0], w[1]) || 1),
          ),
        ),
      sv = X.filter((x, k) => Y[k] * (sw[0] * x[0] + sw[1] * x[1] + sb) <= 1.0001).length,
      gAug = conv
        ? Math.min(...X.map((x, k) => (Y[k] * (w[0] * x[0] + w[1] * x[1] + b)) / aug(w, b)))
        : null;
    return {
      points: n,
      perceptron: {
        converged: !!conv,
        epochsToConverge: conv,
        totalMistakes: mistakes,
        accuracyPct: round(pAcc * 100, 1),
        geometricMargin: conv ? round(mg(w, b), 4) : null,
        novikoffMistakeBound: gAug && gAug > 0 ? Math.floor((R / gAug) ** 2) : null,
        boundHolds: gAug && gAug > 0 ? mistakes <= (R / gAug) ** 2 + 1e-9 : null,
      },
      svmPegasos: {
        accuracyPct: round(accuracy(y, pred(sw, sb)) * 100, 1),
        weights: sw.map((v) => round(v, 4)),
        geometricMargin: round(mg(sw, sb), 4),
        supportVectors: sv,
        supportVectorPct: round((sv / n) * 100, 1),
      },
      reading:
        "The perceptron stops at ANY separating line; the SVM seeks the maximum-margin one, which generalises better. Larger lambda = wider margin but more training errors. If the classes overlap the perceptron never converges.",
    };
  },
});
