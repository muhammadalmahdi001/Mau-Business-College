import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean } from "../../core/util.mjs";
const OPS = {
  eq: (a, b) => a === b,
  gt: (a, b) => a > b,
  gte: (a, b) => a >= b,
  lt: (a, b) => a < b,
  lte: (a, b) => a <= b,
  in: (a, b) => b.includes(a),
};
export default svc({
  id: "INS-010",
  lab: "INSLAB",
  title: "Underwriting decision rules engine",
  summary:
    "Evaluates configurable rules against a synthetic applicant: decline overrides refer overrides accept-with-loading; produces a decision with an auditable rationale listing every rule that fired.",
  fields: [
    f("applicant", "json", {
      age: 24,
      yearsLicensed: 1,
      claimsLast3y: 2,
      vehicleValue: 4200000,
      use: "commercial",
      convictions: 0,
    }),
    f("rules", "json", [
      {
        id: "U1",
        when: { field: "claimsLast3y", op: "gte", value: 4 },
        action: "decline",
        reason: "4+ claims in 3 years",
      },
      {
        id: "U2",
        when: { field: "convictions", op: "gte", value: 2 },
        action: "decline",
        reason: "multiple convictions",
      },
      {
        id: "U3",
        when: { field: "vehicleValue", op: "gt", value: 4000000 },
        action: "refer",
        reason: "value above delegated authority",
      },
      {
        id: "U4",
        when: { field: "yearsLicensed", op: "lt", value: 2 },
        action: "loading",
        pct: 15,
        reason: "inexperienced driver",
      },
      {
        id: "U5",
        when: { field: "claimsLast3y", op: "gte", value: 2 },
        action: "loading",
        pct: 10,
        reason: "claims frequency",
      },
    ]),
  ],
  run(i) {
    const fired = [];
    for (const r of i.rules) {
      const op = OPS[r.when.op];
      need(op, `rule ${r.id}: unknown operator ${r.when.op}`);
      need(r.when.field in i.applicant, `rule ${r.id}: applicant has no field ${r.when.field}`);
      if (op(i.applicant[r.when.field], r.when.value)) fired.push(r);
    }
    const decl = fired.filter((r) => r.action === "decline"),
      ref = fired.filter((r) => r.action === "refer"),
      load = fired.filter((r) => r.action === "loading"),
      total = sum(load.map((r) => r.pct));
    const decision = decl.length
      ? "DECLINE"
      : ref.length
        ? "REFER TO SENIOR UNDERWRITER"
        : load.length
          ? "ACCEPT WITH LOADING"
          : "ACCEPT STANDARD";
    return {
      decision,
      totalLoadingPct: decl.length || ref.length ? null : total,
      rulesFired: fired.map((r) => ({ id: r.id, action: r.action, reason: r.reason, pct: r.pct })),
      rationale: `${decision}: ${fired.map((r) => r.reason).join("; ") || "no adverse factors"}`,
      audit: { rulesEvaluated: i.rules.length, precedence: "decline > refer > loading > standard" },
      disclaimer: "TRAINING SIMULATION on synthetic applicants.",
    };
  },
});
