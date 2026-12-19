import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha, csv, rng, VErr } from "../../core/util.mjs";
import { sd, median, quantile, ols, pearson } from "../../core/stats.mjs";
export default svc({
  id: "AIL-012",
  lab: "AILAB",
  title: "Model metric interpretation & threshold selection",
  summary:
    "From true labels and model scores computes confusion matrix, precision/recall/F1/MCC at a threshold, ROC-AUC and the best threshold by F1 and Youden J; flags the accuracy paradox on imbalanced data.",
  fields: [
    f("yTrue", "json", [1, 0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1]),
    f(
      "scores",
      "json",
      [
        0.9, 0.2, 0.3, 0.7, 0.4, 0.45, 0.1, 0.05, 0.2, 0.35, 0.8, 0.15, 0.3, 0.25, 0.1, 0.4, 0.2,
        0.05, 0.3, 0.6,
      ],
    ),
    f("threshold", "number", 0.5),
  ],
  run(i) {
    const y = i.yTrue,
      s = i.scores;
    need(y.length === s.length && y.length > 1, "yTrue and scores must be equal length");
    need(
      y.every((v) => v === 0 || v === 1),
      "labels must be 0/1",
    );
    const at = (th) => {
      let tp = 0,
        fp = 0,
        tn = 0,
        fn = 0;
      y.forEach((v, k) => {
        const p = s[k] >= th ? 1 : 0;
        if (p && v) tp++;
        else if (p) fp++;
        else if (v) fn++;
        else tn++;
      });
      const prec = tp + fp ? tp / (tp + fp) : 0,
        rec = tp + fn ? tp / (tp + fn) : 0,
        spec = tn + fp ? tn / (tn + fp) : 0,
        d = Math.sqrt((tp + fp) * (tp + fn) * (tn + fp) * (tn + fn));
      return {
        tp,
        fp,
        tn,
        fn,
        accuracy: (tp + tn) / y.length,
        precision: prec,
        recall: rec,
        specificity: spec,
        f1: prec + rec ? (2 * prec * rec) / (prec + rec) : 0,
        mcc: d ? (tp * tn - fp * fn) / d : 0,
        youden: rec + spec - 1,
      };
    };
    const pos = y
        .map((v, k) => [v, s[k]])
        .filter(([v]) => v === 1)
        .map(([, x]) => x),
      neg = y
        .map((v, k) => [v, s[k]])
        .filter(([v]) => v === 0)
        .map(([, x]) => x);
    need(pos.length && neg.length, "need both classes");
    let wins = 0;
    for (const p of pos) for (const n of neg) wins += p > n ? 1 : p === n ? 0.5 : 0;
    const auc = wins / (pos.length * neg.length),
      ths = [...new Set(s)].sort((a, b) => a - b),
      cand = ths.map((t) => ({ t, ...at(t) })),
      bestF = cand.reduce((a, b) => (b.f1 > a.f1 ? b : a)),
      bestY = cand.reduce((a, b) => (b.youden > a.youden ? b : a)),
      m = at(i.threshold),
      prev = pos.length / y.length,
      r = (o) =>
        Object.fromEntries(
          Object.entries(o).map(([k, v]) => [k, typeof v === "number" ? round(v, 3) : v]),
        );
    return {
      atThreshold: { threshold: i.threshold, ...r(m) },
      rocAuc: round(auc, 3),
      bestByF1: { threshold: bestF.t, f1: round(bestF.f1, 3) },
      bestByYouden: { threshold: bestY.t, j: round(bestY.youden, 3) },
      prevalence: round(prev, 3),
      accuracyParadox:
        prev < 0.3 && m.accuracy > 1 - prev - 0.05
          ? `A model that predicts "0" for everyone would score ${round(1 - prev, 2)} accuracy: judge by precision/recall/AUC, not accuracy`
          : null,
      interpretation: `At ${i.threshold}, the model finds ${round(m.recall * 100, 0)}% of positives (recall) and ${round(m.precision * 100, 0)}% of its alerts are correct (precision).`,
    };
  },
});
