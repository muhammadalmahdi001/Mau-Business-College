import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean } from "../../core/util.mjs";
export default svc({
  id: "FSS-018",
  lab: "FSSLAB",
  title: "Funnel conversion & retention/cancellation analysis",
  summary:
    "Stage-to-stage conversion and drop-off with the biggest leak highlighted, plus monthly cohort churn and retention curve from signup/cancel counts.",
  fields: [
    f("funnel", "json", [
      { stage: "Leads", n: 1000 },
      { stage: "Contacted", n: 640 },
      { stage: "Needs analysis", n: 310 },
      { stage: "Proposal", n: 150 },
      { stage: "Sold", n: 48 },
    ]),
    f("cohort", "json", { start: 48, cancelledByMonth: [2, 3, 1, 4, 2, 1] }),
  ],
  run(i) {
    const F = i.funnel;
    need(
      F.length >= 2 && F.every((s, k) => k === 0 || s.n <= F[k - 1].n),
      "funnel counts must be non-increasing",
    );
    const st = F.slice(1).map((s, k) => ({
        from: F[k].stage,
        to: s.stage,
        conversionPct: round((s.n / F[k].n) * 100, 1),
        lost: F[k].n - s.n,
      })),
      leak = st.reduce((a, b) => (b.lost > a.lost ? b : a)),
      worstRate = st.reduce((a, b) => (b.conversionPct < a.conversionPct ? b : a));
    let alive = i.cohort.start;
    const ret = i.cohort.cancelledByMonth.map((c, k) => {
        alive -= c;
        need(alive >= 0, "cancellations exceed cohort size");
        return {
          month: k + 1,
          cancelled: c,
          active: alive,
          retentionPct: round((alive / i.cohort.start) * 100, 1),
          monthlyChurnPct: round((c / (alive + c)) * 100, 2),
        };
      }),
      avgChurn = mean(ret.map((r) => r.monthlyChurnPct));
    return {
      overallConversionPct: round((F.at(-1).n / F[0].n) * 100, 2),
      stages: st,
      biggestAbsoluteLeak: `${leak.from} → ${leak.to} (${leak.lost} lost)`,
      weakestConversion: `${worstRate.from} → ${worstRate.to} (${worstRate.conversionPct}%)`,
      retention: ret,
      averageMonthlyChurnPct: round(avgChurn, 2),
      impliedCustomerLifetimeMonths: avgChurn ? round(100 / avgChurn, 1) : null,
    };
  },
});
