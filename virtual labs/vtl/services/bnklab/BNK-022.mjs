import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean } from "../../core/util.mjs";
export default svc({
  id: "BNK-022",
  lab: "BNKLAB",
  title: "Interest calculation: conventions & compounding",
  summary:
    "Computes simple and compound interest between dates under Actual/365, Actual/360 and 30/360 conventions, with compounding frequency and effective annual rate.",
  fields: [
    f("principal", "number", 500000),
    f("annualRatePct", "number", 9),
    f("from", "text", "2026-01-15"),
    f("to", "text", "2026-09-30"),
    f("compoundsPerYear", "number", 4),
  ],
  run(i) {
    const d = (s) => {
        const t = new Date(s + "T00:00:00Z");
        need(!isNaN(t), `Invalid date ${s}`);
        return t;
      },
      a = d(i.from),
      b = d(i.to);
    need(b > a && i.principal > 0, "to must be after from; principal > 0");
    const act = Math.round((b - a) / 864e5),
      d30 = (() => {
        let d1 = Math.min(30, a.getUTCDate()),
          d2 = b.getUTCDate();
        if (d2 === 31 && d1 === 30) d2 = 30;
        return (
          360 * (b.getUTCFullYear() - a.getUTCFullYear()) +
          30 * (b.getUTCMonth() - a.getUTCMonth()) +
          (d2 - d1)
        );
      })(),
      r = i.annualRatePct / 100,
      conv = { "Actual/365": [act, 365], "Actual/360": [act, 360], "30/360": [d30, 360] },
      rows = Object.entries(conv).map(([k, [days, base]]) => ({
        convention: k,
        days,
        yearFraction: round(days / base, 5),
        simpleInterest: round(i.principal * r * (days / base), 2),
        compoundInterest: round(
          i.principal * ((1 + r / i.compoundsPerYear) ** (i.compoundsPerYear * (days / base)) - 1),
          2,
        ),
      }));
    return {
      conventions: rows,
      effectiveAnnualRatePct: round(
        ((1 + r / i.compoundsPerYear) ** i.compoundsPerYear - 1) * 100,
        4,
      ),
      nominalRatePct: i.annualRatePct,
      note: "Same quoted rate gives different amounts under different day-count conventions: always state the convention.",
    };
  },
});
