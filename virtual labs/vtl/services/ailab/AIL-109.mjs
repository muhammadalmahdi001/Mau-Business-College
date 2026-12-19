import { svc, f } from "../../core/define.mjs";
import { need, rng, round } from "../../core/util.mjs";
import { blobs, scaler, knn, accuracy, shuffle } from "../../core/lib/ml.mjs";
import { mean, sd } from "../../core/stats.mjs";
export default svc({
  id: "AIL-109",
  lab: "AILAB",
  title: "K-fold cross-validation & hyper-parameter selection without test leakage",
  summary:
    "Selects k for a k-NN classifier by k-fold cross-validation on the training portion only (scaler fitted inside each fold), reports mean and spread per setting, then scores the untouched test set once, and demonstrates how scaling before splitting leaks information.",
  fields: [
    f("folds", "number", 5),
    f("candidateK", "json", [1, 3, 5, 9, 15, 25]),
    f("samples", "number", 300),
    f("separation", "number", 1.2),
    f("seed", "text", "cv-1"),
  ],
  run(i) {
    need(
      i.folds >= 2 && i.folds <= 20 && i.samples >= 60 && i.samples <= 3000,
      "folds 2-20, samples 60-3000",
    );
    const D = blobs(i.seed, i.samples, i.separation),
      r = rng(i.seed + "c"),
      ord = shuffle(
        D.X.map((_, k) => k),
        r,
      ),
      cut = Math.floor(ord.length * 0.75),
      tr = ord.slice(0, cut),
      te = ord.slice(cut),
      fold = (k) => tr.filter((_, p) => p % i.folds === k),
      results = i.candidateK.map((kk) => {
        const accs = [];
        for (let k = 0; k < i.folds; k++) {
          const va = fold(k),
            tt = tr.filter((x) => !va.includes(x)),
            sc = scaler(tt.map((x) => D.X[x]));
          accs.push(
            accuracy(
              va.map((x) => D.y[x]),
              knn(
                sc.apply(tt.map((x) => D.X[x])),
                tt.map((x) => D.y[x]),
                sc.apply(va.map((x) => D.X[x])),
                kk,
              ),
            ),
          );
        }
        return {
          k: kk,
          meanAcc: round(mean(accs), 4),
          sdAcc: round(sd(accs), 4),
          folds: accs.map((a) => round(a, 3)),
        };
      }),
      best = [...results].sort((a, b) => b.meanAcc - a.meanAcc || a.k - b.k)[0],
      oneSE = results
        .filter((x) => x.meanAcc >= best.meanAcc - best.sdAcc / Math.sqrt(i.folds))
        .sort((a, b) => b.k - a.k)[0],
      scF = scaler(tr.map((x) => D.X[x])),
      testAcc = accuracy(
        te.map((x) => D.y[x]),
        knn(
          scF.apply(tr.map((x) => D.X[x])),
          tr.map((x) => D.y[x]),
          scF.apply(te.map((x) => D.X[x])),
          best.k,
        ),
      ),
      leakSc = scaler(D.X),
      leakAcc = accuracy(
        te.map((x) => D.y[x]),
        knn(
          leakSc.apply(tr.map((x) => D.X[x])),
          tr.map((x) => D.y[x]),
          leakSc.apply(te.map((x) => D.X[x])),
          best.k,
        ),
      );
    return {
      trainSize: tr.length,
      testSize: te.length,
      cvResults: results,
      bestK: best.k,
      oneStandardErrorChoice: oneSE.k,
      honestTestAccuracy: round(testAcc, 4),
      testAccuracyIfScalerLeaked: round(leakAcc, 4),
      leakageDifference: round(leakAcc - testAcc, 4),
      lessons: [
        "Fit every preprocessing step inside the training fold only",
        "Touch the test set once, after all choices are made",
        "Prefer the simplest model within one standard error of the best",
      ],
    };
  },
});
