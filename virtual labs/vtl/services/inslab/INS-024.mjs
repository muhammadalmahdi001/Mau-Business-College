import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean } from "../../core/util.mjs";
export default svc({
  id: "INS-024",
  lab: "INSLAB",
  title: "Claim settlement calculation & authority check",
  summary:
    "Assesses claim items with depreciation, applies salvage, excess, limit and prior payments to compute the net settlement, and determines the required approval authority level.",
  fields: [
    f("items", "json", [
      { desc: "Laptop (stolen)", claimed: 120000, assessed: 110000, depreciationPct: 25 },
      { desc: "Replacement locks", claimed: 15000, assessed: 12000, depreciationPct: 0 },
    ]),
    f("excess", "number", 10000),
    f("salvage", "number", 0),
    f("limit", "number", 150000),
    f("priorPayments", "number", 0),
    f("authority", "json", [
      { level: "Claims officer", upTo: 50000 },
      { level: "Senior claims officer", upTo: 200000 },
      { level: "Claims manager", upTo: 1000000 },
      { level: "Committee", upTo: null },
    ]),
  ],
  run(i) {
    need(i.items.length, "at least one claim item");
    const rows = i.items.map((x) => {
      need(
        x.assessed >= 0 && x.depreciationPct >= 0 && x.depreciationPct <= 100,
        `${x.desc}: invalid amounts`,
      );
      const a = Math.min(x.assessed, x.claimed ?? x.assessed),
        net = a * (1 - x.depreciationPct / 100);
      return {
        item: x.desc,
        claimed: x.claimed,
        assessedCapped: a,
        depreciation: round(a - net),
        net: round(net),
        disallowed: round((x.claimed ?? a) - net),
      };
    });
    let t = sum(rows.map((r) => r.net));
    const steps = [{ step: "Sum of assessed net values", amount: round(t) }];
    t -= i.salvage;
    if (i.salvage) steps.push({ step: "Less salvage recovered", amount: round(t) });
    t = Math.max(0, t - i.excess);
    steps.push({ step: "Less excess", amount: round(t) });
    if (t > i.limit) {
      t = i.limit;
      steps.push({ step: "Capped at limit", amount: t });
    }
    t = Math.max(0, t - i.priorPayments);
    steps.push({ step: "Less prior payments", amount: round(t) });
    const lvl = i.authority.find((a) => a.upTo === null || t <= a.upTo);
    return {
      items: rows,
      steps,
      netSettlement: round(t),
      approvalRequired: lvl?.level,
      paymentInstruction: "SIMULATED payment authorisation - no real funds move",
      disclaimer: "TRAINING SIMULATION on synthetic claims.",
    };
  },
});
