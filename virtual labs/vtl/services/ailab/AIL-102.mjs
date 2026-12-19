import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
import { blobs, scaler, sigmoid, auc, shuffle } from "../../core/lib/ml.mjs";
import { rng } from "../../core/util.mjs";
import { lineChart } from "../../core/svg.mjs";
const conf = (y, p, t) => {
  let tp = 0,
    fp = 0,
    tn = 0,
    fn = 0;
  y.forEach((v, k) => {
    const q = p[k] >= t ? 1 : 0;
    if (v && q) tp++;
    else if (!v && q) fp++;
    else if (!v) tn++;
    else fn++;
  });
  const pr = tp / (tp + fp || 1),
    rc = tp / (tp + fn || 1);
  return {
    threshold: t,
    tp,
    fp,
    tn,
    fn,
    precision: round(pr, 3),
    recall: round(rc, 3),
    f1: round((2 * pr * rc) / (pr + rc || 1), 3),
    accuracy: round((tp + tn) / y.length, 3),
  };
};
export default svc({
  id: "AIL-102",
  lab: "AILAB",
  title: "Logistic regression from scratch: ROC curve, AUC & threshold choice",
  summary:
    "Trains logistic regression with gradient descent and L2 regularisation on seeded two-class data (or your CSV-like arrays), evaluates on a held-out split with ROC points, AUC and a threshold table, and finds the threshold that maximises F1 or meets a recall target.",
  fields: [
    f("separation", "number", 1.8),
    f("samples", "number", 400),
    f("learningRate", "number", 0.3),
    f("epochs", "number", 300),
    f("l2", "number", 0.01),
    f("minRecall", "number", 0.9),
    f("seed", "text", "logit-1"),
  ],
  run(i) {
    need(i.samples >= 40 && i.samples <= 5000, "samples 40-5000");
    const D = blobs(i.seed, i.samples, i.separation),
      r = rng(i.seed + "s"),
      order = shuffle(
        D.X.map((_, k) => k),
        r,
      ),
      cut = Math.floor(order.length * 0.7),
      tr = order.slice(0, cut),
      te = order.slice(cut),
      sc = scaler(tr.map((k) => D.X[k])),
      Xtr = sc.apply(tr.map((k) => D.X[k])),
      Xte = sc.apply(te.map((k) => D.X[k])),
      ytr = tr.map((k) => D.y[k]),
      yte = te.map((k) => D.y[k]);
    let w = [0, 0],
      b = 0;
    const loss = [];
    for (let e = 0; e < i.epochs; e++) {
      const g = [0, 0];
      let gb = 0,
        L = 0;
      Xtr.forEach((x, k) => {
        const p = sigmoid(w[0] * x[0] + w[1] * x[1] + b),
          err = p - ytr[k];
        g[0] += err * x[0];
        g[1] += err * x[1];
        gb += err;
        L += -(ytr[k] * Math.log(p + 1e-12) + (1 - ytr[k]) * Math.log(1 - p + 1e-12));
      });
      w = w.map((v, j) => v - i.learningRate * (g[j] / Xtr.length + i.l2 * v));
      b -= (i.learningRate * gb) / Xtr.length;
      loss.push(L / Xtr.length);
    }
    const ps = Xte.map((x) => sigmoid(w[0] * x[0] + w[1] * x[1] + b)),
      A = auc(yte, ps),
      roc = [];
    for (let t = 1; t >= 0; t -= 0.05) {
      const c = conf(yte, ps, t);
      roc.push({ threshold: round(t, 2), tpr: c.recall, fpr: round(c.fp / (c.fp + c.tn || 1), 3) });
    }
    const table = Array.from({ length: 19 }, (_, k) => conf(yte, ps, (k + 1) / 20)),
      bestF1 = [...table].sort((a, b) => b.f1 - a.f1)[0],
      meet = table
        .filter((c) => c.recall >= i.minRecall)
        .sort((a, b) => b.precision - a.precision)[0];
    return {
      trainSize: tr.length,
      testSize: te.length,
      weights: w.map((v) => round(v, 3)),
      bias: round(b, 3),
      finalTrainLogLoss: round(loss.at(-1), 4),
      testAuc: round(A, 4),
      auc_meaning: A > 0.9 ? "excellent separation" : A > 0.8 ? "good" : A > 0.7 ? "fair" : "weak",
      bestF1Threshold: bestF1,
      thresholdMeetingRecallTarget: meet || `no threshold reaches recall ${i.minRecall}`,
      thresholdTable: table,
      note: "AUC is threshold-free; the operating threshold must come from the cost of false positives vs false negatives.",
      svg: lineChart({
        title: "ROC: true-positive rate vs false-positive rate (sorted by FPR)",
        xs: [...roc].sort((a, b) => a.fpr - b.fpr).map((p) => p.fpr),
        series: [{ name: "TPR", values: [...roc].sort((a, b) => a.fpr - b.fpr).map((p) => p.tpr) }],
      }),
    };
  },
});
