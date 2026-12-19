import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha, csv, rng, VErr } from "../../core/util.mjs";
import { sd, median, quantile, ols, pearson } from "../../core/stats.mjs";
export default svc({
  id: "AIL-013",
  lab: "AILAB",
  title: "Over/under-fitting experiment",
  summary:
    "Fits polynomial models of increasing degree by least squares on seeded noisy data, compares train vs test error, picks the best degree and diagnoses underfit/overfit from the error gap.",
  fields: [
    f("seed", "text", "exp1"),
    f("n", "number", 24),
    f("noise", "number", 0.25),
    f("maxDegree", "number", 9),
    f("testPct", "number", 40),
  ],
  run(i) {
    need(
      i.n >= 12 && i.n <= 200 && i.maxDegree >= 1 && i.maxDegree <= 12,
      "n 12-200, maxDegree 1-12",
    );
    const r = rng(i.seed),
      pts = Array.from({ length: i.n }, () => {
        const x = r() * 2 - 1;
        return { x, y: Math.sin(2.5 * x) + i.noise * r.norm() };
      }).sort(() => r() - 0.5),
      nt = Math.round((i.n * i.testPct) / 100),
      test = pts.slice(0, nt),
      train = pts.slice(nt);
    need(train.length > i.maxDegree + 1, "too few training points for this degree");
    const row = (x, d) => Array.from({ length: d + 1 }, (_, p) => x ** p),
      mse = (set, b, d) =>
        mean(set.map((p) => (p.y - sum(row(p.x, d).map((v, k) => v * b[k]))) ** 2));
    const res = [];
    for (let d = 1; d <= i.maxDegree; d++) {
      const b = ols(
        train.map((p) => row(p.x, d)),
        train.map((p) => p.y),
      );
      res.push({
        degree: d,
        trainMSE: round(mse(train, b, d), 4),
        testMSE: round(mse(test, b, d), 4),
      });
    }
    const best = res.reduce((a, b) => (b.testMSE < a.testMSE ? b : a)),
      irreducible = i.noise ** 2;
    return {
      trainSize: train.length,
      testSize: test.length,
      results: res.map((x) => ({
        ...x,
        gap: round(x.testMSE - x.trainMSE, 4),
        diagnosis:
          x.degree < best.degree && x.testMSE > irreducible * 2
            ? "underfitting (high bias)"
            : x.degree > best.degree && x.testMSE > best.testMSE * 1.5
              ? "overfitting (high variance)"
              : x.degree === best.degree
                ? "best generalisation"
                : "acceptable",
      })),
      bestDegree: best.degree,
      noiseFloorMSE: round(irreducible, 4),
      lesson:
        "Training error keeps falling as complexity grows; test error is U-shaped. Choose complexity using held-out data.",
    };
  },
});
