import { svc, f } from "../../core/define.mjs";
import { need, round, sum } from "../../core/util.mjs";
export default svc({
  id: "INS-101",
  lab: "INSLAB",
  title: "Reinsurance: quota share, surplus and excess-of-loss recoveries",
  summary:
    "Applies a quota-share, a surplus treaty (lines by sum insured) and a per-risk excess-of-loss layer to a portfolio of losses and shows the cedant's retained loss, reinsurer recoveries and ceded premium under each structure.",
  fields: [
    f("quotaSharePct", "number", 30),
    f("retention", "number", 1000000, "surplus retention per risk"),
    f("surplusLines", "number", 4),
    f("xolRetention", "number", 500000),
    f("xolLimit", "number", 2000000),
    f("xolRatePct", "number", 3, "% of subject premium"),
    f("risks", "json", [
      { id: "R1", sumInsured: 800000, premium: 24000, loss: 120000 },
      { id: "R2", sumInsured: 3000000, premium: 90000, loss: 1800000 },
      { id: "R3", sumInsured: 4500000, premium: 120000, loss: 0 },
      { id: "R4", sumInsured: 9000000, premium: 250000, loss: 2600000 },
    ]),
  ],
  run(i) {
    need(
      i.risks.length && i.retention > 0 && i.quotaSharePct >= 0 && i.quotaSharePct <= 100,
      "risks, retention>0, quota 0-100",
    );
    const subj = sum(i.risks.map((r) => r.premium)),
      rows = i.risks.map((r) => {
        need(
          r.sumInsured > 0 && r.premium >= 0 && r.loss >= 0 && r.loss <= r.sumInsured,
          `${r.id}: 0<=loss<=sumInsured`,
        );
        const qs = r.loss * (i.quotaSharePct / 100),
          cap = i.retention * (1 + i.surplusLines),
          ceded = Math.min(Math.max(r.sumInsured - i.retention, 0), i.retention * i.surplusLines),
          sp = ceded / r.sumInsured,
          over = Math.max(0, r.sumInsured - cap),
          xol = Math.min(Math.max(r.loss - i.xolRetention, 0), i.xolLimit);
        return {
          risk: r.id,
          sumInsured: r.sumInsured,
          loss: r.loss,
          quotaShareRecovery: round(qs, 0),
          surplusCededPct: round(sp * 100, 1),
          surplusRecovery: round(r.loss * sp, 0),
          uncoveredAboveTreatyCapacity: over,
          xolRecovery: round(xol, 0),
          xolRetainedLoss: round(r.loss - xol, 0),
        };
      }),
      loss = sum(i.risks.map((r) => r.loss)),
      xolPrem = (subj * i.xolRatePct) / 100,
      qsPrem = (subj * i.quotaSharePct) / 100,
      spPrem = sum(i.risks.map((r, k) => (r.premium * rows[k].surplusCededPct) / 100));
    return {
      perRisk: rows,
      comparison: [
        {
          structure: "Quota share",
          cededPremium: round(qsPrem, 0),
          recoveries: round(sum(rows.map((r) => r.quotaShareRecovery)), 0),
          retainedLoss: round(loss - sum(rows.map((r) => r.quotaShareRecovery)), 0),
          netCost: round(qsPrem - sum(rows.map((r) => r.quotaShareRecovery)), 0),
        },
        {
          structure: "Surplus",
          cededPremium: round(spPrem, 0),
          recoveries: round(sum(rows.map((r) => r.surplusRecovery)), 0),
          retainedLoss: round(loss - sum(rows.map((r) => r.surplusRecovery)), 0),
          netCost: round(spPrem - sum(rows.map((r) => r.surplusRecovery)), 0),
        },
        {
          structure: "Per-risk XoL",
          cededPremium: round(xolPrem, 0),
          recoveries: round(sum(rows.map((r) => r.xolRecovery)), 0),
          retainedLoss: round(loss - sum(rows.map((r) => r.xolRecovery)), 0),
          netCost: round(xolPrem - sum(rows.map((r) => r.xolRecovery)), 0),
        },
      ],
      grossLoss: loss,
      subjectPremium: subj,
      warnings: rows
        .filter((r) => r.uncoveredAboveTreatyCapacity > 0)
        .map(
          (r) =>
            `${r.risk}: sum insured exceeds treaty capacity by ${r.uncoveredAboveTreatyCapacity}: needs facultative cover`,
        ),
      note: "Single-year illustration with no commissions, reinstatements or aggregate limits.",
    };
  },
});
