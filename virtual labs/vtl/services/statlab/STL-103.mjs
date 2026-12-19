import { svc, f } from "../../core/define.mjs";
import { need, round, rng } from "../../core/util.mjs";
import { mean } from "../../core/stats.mjs";
import { lineChart } from "../../core/svg.mjs";
const K = {
  2: [1.88, 0, 3.267, 1.128],
  3: [1.023, 0, 2.574, 1.693],
  4: [0.729, 0, 2.282, 2.059],
  5: [0.577, 0, 2.114, 2.326],
  6: [0.483, 0, 2.004, 2.534],
  7: [0.419, 0.076, 1.924, 2.704],
  8: [0.373, 0.136, 1.864, 2.847],
  9: [0.337, 0.184, 1.816, 2.97],
  10: [0.308, 0.223, 1.777, 3.078],
};
export default svc({
  id: "STL-103",
  lab: "STATLAB",
  title: "Statistical process control: X-bar/R charts, Western Electric rules & Cp/Cpk",
  summary:
    "Builds X-bar and R control limits from subgroup data (standard A2/D3/D4/d2 constants), applies the Western Electric run rules to flag out-of-control signals, and computes process capability Cp/Cpk against specification limits.",
  fields: [
    f("subgroups", "json", []),
    f("subgroupSize", "number", 5),
    f("lsl", "number", 9.4),
    f("usl", "number", 10.6),
    f("seed", "text", "spc-1"),
  ],
  run(i) {
    let S = i.subgroups;
    const n = i.subgroupSize;
    need(K[n], "subgroupSize 2-10");
    if (!Array.isArray(S) || !S.length) {
      const r = rng(i.seed);
      S = Array.from({ length: 25 }, (_, k) =>
        Array.from({ length: n }, () => 10 + r.norm() * 0.22 + (k >= 16 ? 0.28 : 0)),
      );
    }
    need(
      S.length >= 10 && S.every((g) => g.length === n && g.every(Number.isFinite)),
      `need >= 10 subgroups of ${n} numbers`,
    );
    const xb = S.map(mean),
      R = S.map((g) => Math.max(...g) - Math.min(...g)),
      X = mean(xb),
      Rb = mean(R),
      [A2, D3, D4, d2] = K[n],
      UCL = X + A2 * Rb,
      LCL = X - A2 * Rb,
      sig = (UCL - X) / 3,
      sw = Rb / d2,
      signals = [];
    xb.forEach((v, k) => {
      if (v > UCL || v < LCL)
        signals.push({ subgroup: k + 1, rule: "1 point beyond 3 sigma", value: round(v, 3) });
      const w = xb.slice(Math.max(0, k - 2), k + 1);
      if (
        w.length === 3 &&
        (w.filter((x) => x > X + 2 * sig).length >= 2 ||
          w.filter((x) => x < X - 2 * sig).length >= 2)
      )
        signals.push({ subgroup: k + 1, rule: "2 of 3 beyond 2 sigma (same side)" });
      const w5 = xb.slice(Math.max(0, k - 4), k + 1);
      if (
        w5.length === 5 &&
        (w5.filter((x) => x > X + sig).length >= 4 || w5.filter((x) => x < X - sig).length >= 4)
      )
        signals.push({ subgroup: k + 1, rule: "4 of 5 beyond 1 sigma (same side)" });
      const w8 = xb.slice(Math.max(0, k - 7), k + 1);
      if (w8.length === 8 && (w8.every((x) => x > X) || w8.every((x) => x < X)))
        signals.push({ subgroup: k + 1, rule: "8 in a row on one side of the centre line" });
    });
    R.forEach((v, k) => {
      if (v > D4 * Rb || v < D3 * Rb)
        signals.push({ subgroup: k + 1, rule: "range beyond limits", value: round(v, 3) });
    });
    const cp = (i.usl - i.lsl) / (6 * sw),
      cpk = Math.min(i.usl - X, X - i.lsl) / (3 * sw);
    return {
      xbarChart: { centre: round(X, 4), ucl: round(UCL, 4), lcl: round(LCL, 4) },
      rChart: { centre: round(Rb, 4), ucl: round(D4 * Rb, 4), lcl: round(D3 * Rb, 4) },
      sigmaWithin: round(sw, 4),
      signals: signals.filter(
        (s, k, a) => a.findIndex((t) => t.subgroup === s.subgroup && t.rule === s.rule) === k,
      ),
      inControl: signals.length === 0,
      firstSignalAt: signals.length ? Math.min(...signals.map((s) => s.subgroup)) : null,
      capability: {
        cp: round(cp, 3),
        cpk: round(cpk, 3),
        verdict: cpk >= 1.33 ? "capable" : cpk >= 1 ? "marginal" : "NOT capable",
        offCentreBy: round(X - (i.usl + i.lsl) / 2, 4),
        expectedOutOfSpecPpm: Math.round(
          (1 - (ncdfLocal((i.usl - X) / sw) - ncdfLocal((i.lsl - X) / sw))) * 1e6,
        ),
      },
      advice:
        "Capability is only meaningful when the process is in statistical control: fix special causes first.",
      svg: lineChart({
        title: "X-bar chart",
        xs: xb.map((_, k) => k + 1),
        series: [
          { name: "mean", values: xb },
          { name: "UCL", values: xb.map(() => UCL) },
          { name: "LCL", values: xb.map(() => LCL) },
        ],
      }),
    };
  },
});
const ncdfLocal = (x) =>
  0.5 *
  (1 +
    (() => {
      const s = Math.sign(x),
        a = Math.abs(x) / Math.SQRT2,
        t = 1 / (1 + 0.3275911 * a);
      return (
        s *
        (1 -
          ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t +
            0.254829592) *
            t *
            Math.exp(-a * a))
      );
    })());
