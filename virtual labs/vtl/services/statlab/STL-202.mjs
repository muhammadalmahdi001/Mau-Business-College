import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
import { rank, ncdf } from "../../core/stats.mjs";
const binom2 = (k, n) => {
  let lc = 0;
  const lg = (x) => {
    let s = 0;
    for (let q = 2; q <= x; q++) s += Math.log(q);
    return s;
  };
  const pmf = (j) => Math.exp(lg(n) - lg(j) - lg(n - j) - n * Math.log(2));
  let tail = 0;
  for (let j = 0; j <= Math.min(k, n - k); j++) tail += pmf(j);
  return Math.min(1, 2 * tail);
};
export default svc({
  id: "STL-202",
  lab: "STATLAB",
  title:
    "Wilcoxon signed-rank test (exact & normal) with sign test and effect size for paired data",
  summary:
    "Tests paired before/after measurements without assuming normality: drops zero differences, ranks absolute differences with tie averaging, computes W+ and W-, an exact two-sided p-value by counting rank-sum subsets (no ties, n <= 25) or the tie-corrected normal approximation, the sign test for comparison and the matched-pairs rank-biserial effect size.",
  fields: [
    f("before", "json", [72, 65, 80, 58, 90, 77, 66, 84, 70, 61, 75, 69]),
    f("after", "json", [78, 70, 79, 66, 94, 85, 72, 90, 70, 67, 83, 74]),
  ],
  run(i) {
    need(
      Array.isArray(i.before) &&
        i.before.length === i.after.length &&
        i.before.length >= 5 &&
        [...i.before, ...i.after].every(Number.isFinite),
      "before/after: equal-length numeric arrays, n >= 5",
    );
    const d0 = i.after.map((a, k) => a - i.before[k]),
      d = d0.filter((x) => x !== 0),
      n = d.length;
    need(n >= 5, "fewer than 5 non-zero differences: the test has no power");
    const ab = d.map(Math.abs),
      rk = rank(ab),
      Wp = rk.reduce((s, r, k) => s + (d[k] > 0 ? r : 0), 0),
      Wm = (n * (n + 1)) / 2 - Wp,
      W = Math.min(Wp, Wm),
      hasTies = new Set(ab).size < n;
    let p, method;
    if (!hasTies && n <= 25) {
      const tot = (n * (n + 1)) / 2,
        ways = Array(tot + 1).fill(0);
      ways[0] = 1;
      for (let r = 1; r <= n; r++) for (let s = tot; s >= r; s--) ways[s] += ways[s - r];
      let low = 0;
      for (let s = 0; s <= W; s++) low += ways[s];
      p = Math.min(1, (2 * low) / 2 ** n);
      method = "exact (subset-sum counting)";
    } else {
      const mu = (n * (n + 1)) / 4,
        tieSum = [...ab.reduce((m, v) => m.set(v, (m.get(v) || 0) + 1), new Map()).values()].reduce(
          (s, t) => s + t ** 3 - t,
          0,
        ),
        sd = Math.sqrt((n * (n + 1) * (2 * n + 1)) / 24 - tieSum / 48),
        z = (Math.abs(Wp - mu) - 0.5) / sd;
      p = Math.min(1, 2 * (1 - ncdf(z)));
      method = "normal approximation with continuity and tie correction";
    }
    const pos = d.filter((x) => x > 0).length,
      ties0 = d0.length - n;
    const sign = binom2(Math.min(pos, n - pos), n);
    return {
      pairs: i.before.length,
      zeroDifferencesDropped: ties0,
      n,
      medianDifference: round([...d].sort((a, b) => a - b)[Math.floor(n / 2)], 2),
      Wplus: round(Wp, 2),
      Wminus: round(Wm, 2),
      statisticW: round(W, 2),
      method,
      pValueTwoSided: +p.toPrecision(4),
      significantAt5pct: p < 0.05,
      rankBiserialEffect: round((Wp - Wm) / (Wp + Wm), 3),
      signTest: { positive: pos, negative: n - pos, pValueTwoSided: +sign.toPrecision(4) },
      reading:
        "The signed-rank test uses the size of differences as well as direction, so it is more powerful than the sign test when differences are roughly symmetric. Assumes pairs are independent and the distribution of differences is symmetric about the median.",
    };
  },
});
