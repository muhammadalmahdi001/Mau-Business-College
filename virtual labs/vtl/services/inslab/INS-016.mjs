import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean } from "../../core/util.mjs";
const SHORT = [
  [7, 0.1],
  [14, 0.2],
  [30, 0.3],
  [60, 0.4],
  [91, 0.5],
  [122, 0.6],
  [152, 0.7],
  [183, 0.75],
  [213, 0.8],
  [243, 0.85],
  [274, 0.9],
  [305, 0.95],
  [366, 1],
];
export default svc({
  id: "INS-016",
  lab: "INSLAB",
  title: "Policy lifecycle: cancellation, endorsement, reinstatement",
  summary:
    "Computes pro-rata refunds (insurer cancels), short-period scale refunds (insured cancels), mid-term endorsement additional/return premium and lapse/reinstatement effect, from dates.",
  fields: [
    f("action", "text", "cancel-insured", "cancel-insurer | cancel-insured | endorse | reinstate"),
    f("start", "text", "2026-01-01"),
    f("end", "text", "2026-12-31"),
    f("effective", "text", "2026-05-01"),
    f("annualPremium", "number", 60000),
    f("newAnnualPremium", "number", 72000),
    f("lapseDays", "number", 20),
  ],
  run(i) {
    const d = (s) => {
        const t = Date.parse(s);
        need(!isNaN(t), `Invalid date ${s}`);
        return t;
      },
      S = d(i.start),
      E = d(i.end),
      X = d(i.effective),
      day = 864e5,
      term = Math.round((E - S) / day) + 1,
      used = Math.round((X - S) / day),
      left = term - used;
    need(S < E && X >= S && X <= E, "effective date must lie within the period");
    const P = i.annualPremium;
    if (i.action === "cancel-insurer") {
      const earned = (P * used) / term;
      return {
        method: "pro-rata (insurer cancels)",
        termDays: term,
        daysOnRisk: used,
        earnedPremium: round(earned),
        refund: round(P - earned),
      };
    }
    if (i.action === "cancel-insured") {
      const pct = SHORT.find(([dd]) => used <= dd)[1],
        earned = P * Math.max(pct, 0),
        min = Math.min(P, earned);
      return {
        method: "short-period scale (insured cancels)",
        termDays: term,
        daysOnRisk: used,
        scalePctRetained: pct * 100,
        earnedPremium: round(min),
        refund: round(P - min),
        note: "Scale is a training table; real insurers publish their own.",
      };
    }
    if (i.action === "endorse") {
      const diff = i.newAnnualPremium - P,
        adj = (diff * left) / term;
      return {
        method: "pro-rata on remaining term",
        remainingDays: left,
        annualDifference: round(diff),
        adjustmentPremium: round(adj),
        type: adj >= 0 ? "additional premium (AP)" : "return premium (RP)",
      };
    }
    if (i.action === "reinstate")
      return {
        method: "reinstatement after lapse",
        uncoveredDays: i.lapseDays,
        coverageGap: `No cover from ${new Date(X).toISOString().slice(0, 10)} for ${i.lapseDays} days: losses in the gap are not payable`,
        premiumAdjustment: round(-(P * i.lapseDays) / term),
        note: "Insurers may re-underwrite or require a no-claims declaration.",
      };
    need(false, "action must be cancel-insurer | cancel-insured | endorse | reinstate");
  },
});
