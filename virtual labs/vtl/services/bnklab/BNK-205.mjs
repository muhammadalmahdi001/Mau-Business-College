import { svc, f } from "../../core/define.mjs";
import { need, round, rng } from "../../core/util.mjs";
import { auc } from "../../core/lib/ml.mjs";
export default svc({
  id: "BNK-205",
  lab: "BNKLAB",
  title: "Scorecard validation: KS, Gini/AUC, score bands, weight of evidence & information value",
  summary:
    "Validates a credit scorecard on outcome data: bad rate per score band, weight of evidence and information value of the score, the Kolmogorov-Smirnov separation, AUC and Gini, rank-ordering (monotonic bad rates) and the cut-off trade-off between approval rate and bad rate.",
  fields: [
    f("records", "json", []),
    f("bands", "number", 8),
    f("cutoff", "number", 520),
    f("seed", "text", "sc-1"),
  ],
  run(i) {
    let R = i.records;
    if (!Array.isArray(R) || !R.length) {
      const r = rng(i.seed);
      R = Array.from({ length: 2000 }, () => {
        const s = Math.round(560 + 80 * r.norm()),
          pd = 1 / (1 + Math.exp((s - 470) / 38));
        return { score: s, bad: r() < pd ? 1 : 0 };
      });
    }
    need(
      R.length >= 200 &&
        R.every((x) => Number.isFinite(x.score) && (x.bad === 0 || x.bad === 1)) &&
        i.bands >= 3 &&
        i.bands <= 20,
      ">= 200 records {score,bad}, 3-20 bands",
    );
    const N = R.length,
      B = R.reduce((s, x) => s + x.bad, 0),
      G = N - B;
    need(B >= 10 && G >= 10, "need at least 10 goods and 10 bads");
    const S = [...R].sort((a, b) => a.score - b.score),
      per = Math.ceil(N / i.bands),
      bands = [];
    for (let k = 0; k < N; k += per) {
      const c = S.slice(k, k + per),
        b = c.reduce((s, x) => s + x.bad, 0),
        g = c.length - b,
        dB = (b || 0.5) / B,
        dG = (g || 0.5) / G,
        woe = Math.log(dG / dB);
      bands.push({
        scoreRange: `${c[0].score}-${c.at(-1).score}`,
        accounts: c.length,
        bads: b,
        badRatePct: round((b / c.length) * 100, 2),
        woe: round(woe, 4),
        ivContribution: round((dG - dB) * woe, 5),
      });
    }
    const iv = bands.reduce((s, x) => s + x.ivContribution, 0),
      a = auc(
        R.map((x) => x.bad),
        R.map((x) => -x.score),
      );
    let cb = 0,
      cg = 0,
      ks = 0,
      ksAt = null;
    for (const x of S) {
      x.bad ? cb++ : cg++;
      const d = Math.abs(cb / B - cg / G);
      if (d > ks) {
        ks = d;
        ksAt = x.score;
      }
    }
    const mono = bands.every((x, k) => !k || x.badRatePct <= bands[k - 1].badRatePct + 1e-9),
      appr = R.filter((x) => x.score >= i.cutoff),
      ab = appr.reduce((s, x) => s + x.bad, 0);
    return {
      accounts: N,
      overallBadRatePct: round((B / N) * 100, 2),
      bands,
      informationValue: round(iv, 4),
      ivReading:
        iv < 0.02
          ? "useless"
          : iv < 0.1
            ? "weak"
            : iv < 0.3
              ? "medium"
              : iv < 0.5
                ? "strong"
                : "suspiciously strong: check for leakage",
      auc: round(a, 4),
      gini: round(2 * a - 1, 4),
      ksPct: round(ks * 100, 1),
      ksAtScore: ksAt,
      rankOrdering: mono
        ? "monotonic: higher score, lower bad rate (good)"
        : "NOT monotonic: score bands do not rank risk consistently",
      atCutoff: {
        cutoff: i.cutoff,
        approvalRatePct: round((appr.length / N) * 100, 1),
        badRateAmongApprovedPct: appr.length ? round((ab / appr.length) * 100, 2) : null,
        badsAvoidedPct: round(((B - ab) / B) * 100, 1),
      },
      note: "Validate on out-of-time data, monitor population stability (population stability index) and never use protected attributes. Industry rules of thumb: KS above 30 and Gini above 0.4 are usually acceptable for application scorecards.",
    };
  },
});
